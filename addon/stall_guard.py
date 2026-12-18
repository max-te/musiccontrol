"""Stopgap service: drops JSON-RPC clients that stop reading.

Kodi 21 and 22 send to clients on the JSON-RPC TCP port with a blocking send() and no
timeout. One client that stops reading, such as a frozen background browser, then blocks
notifications to every client until it disconnects (https://github.com/xbmc/xbmc/pull/31347).
Kodi 22 also stops answering requests on that port.

This service runs inside Kodi's process, so it shares Kodi's file descriptors. It watches
the send queue of each client connection. When a queue holds data and has not moved for
STALL_AFTER_S seconds, the service shuts the socket down. The blocked send() then fails,
and Kodi drops the client. Remove this service once Kodi 21 and 22 are no longer in use.
"""

import os
import socket
import time
import xml.etree.ElementTree as ET
from collections.abc import Iterable
from dataclasses import dataclass

SENDER = "webinterface.musiccontrol"
DEFAULT_PORT = 9090
SCAN_INTERVAL_S = 5
# Kodi's own fix drops a client after 5 s without progress; this guard waits longer.
STALL_AFTER_S = 15
ESTABLISHED = "01"


@dataclass(frozen=True)
class Client:
    """A connection to Kodi's JSON-RPC port, identified by its socket inode."""

    inode: int
    peer: str
    queued: int  # bytes sent by Kodi but not yet acknowledged by the peer


class StallTracker:
    """Remembers how long each client's send queue has held the same non-zero size."""

    def __init__(self, stall_after: float):
        self._stall_after = stall_after
        self._unchanged_since: dict[int, tuple[int, float]] = {}

    def update(self, clients: Iterable[Client], now: float) -> list[Client]:
        """Returns the clients whose queue has not moved for a full period."""
        previous = self._unchanged_since
        self._unchanged_since = {}
        stalled = []
        for client in clients:
            if client.queued == 0:
                continue
            queued, since = previous.get(client.inode, (None, now))
            if queued != client.queued:
                since = now
            if now - since >= self._stall_after:
                stalled.append(client)
                since = now
            self._unchanged_since[client.inode] = (client.queued, since)
        return stalled


def parse_clients(table: str, port: int) -> list[Client]:
    """Reads the established connections on a local port from /proc/net/tcp or tcp6."""
    clients = []
    for row in table.splitlines()[1:]:
        fields = row.split()
        local, remote, state, queues, inode = fields[1], fields[2], fields[3], fields[4], fields[9]
        if state != ESTABLISHED or int(local.rsplit(":", 1)[1], 16) != port:
            continue
        clients.append(Client(inode=int(inode), peer=_decode_address(remote), queued=int(queues.split(":")[0], 16)))
    return clients


def _decode_address(address: str) -> str:
    host, port = address.rsplit(":", 1)
    # The kernel prints each 32-bit word of the address in host byte order.
    packed = b"".join(bytes.fromhex(host[i : i + 8])[::-1] for i in range(0, len(host), 8))
    if len(packed) == 4:
        return f"{socket.inet_ntop(socket.AF_INET, packed)}:{int(port, 16)}"
    return f"[{socket.inet_ntop(socket.AF_INET6, packed)}]:{int(port, 16)}"


def list_clients(port: int) -> list[Client]:
    """Lists this process's connections on the port; reading /proc leaves Kodi's sockets untouched."""
    own_inodes = _socket_inodes()
    clients = []
    for table in ("/proc/self/net/tcp", "/proc/self/net/tcp6"):
        try:
            with open(table) as file:
                clients += [c for c in parse_clients(file.read(), port) if c.inode in own_inodes]
        except OSError:
            continue
    return clients


def _socket_inodes() -> dict[int, int]:
    """Maps the inode of each socket this process holds to one descriptor for it."""
    inodes = {}
    for name in os.listdir("/proc/self/fd"):
        try:
            target = os.readlink(f"/proc/self/fd/{name}")
        except OSError:
            continue
        if target.startswith("socket:["):
            inodes[int(target[len("socket:[") : -1])] = int(name)
    return inodes


def shut_down(inode: int) -> bool:
    """Shuts down the socket with this inode and returns whether it was found.

    The shutdown goes through a duplicate descriptor, so Kodi's own descriptor stays open
    and Kodi closes it as usual when it drops the client.
    """
    fd = _socket_inodes().get(inode)
    if fd is None:
        return False
    try:
        duplicate = os.dup(fd)
    except OSError:
        return False
    # Kodi may have closed fd and reused its number since the listing.
    if os.fstat(duplicate).st_ino != inode:
        os.close(duplicate)
        return False
    # Wrapping may change the socket's blocking mode, which no longer matters after shutdown.
    with socket.socket(fileno=duplicate) as sock:
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            return False
    return True


def json_rpc_port(advancedsettings: str) -> int:
    """Reads Kodi's JSON-RPC TCP port, which advancedsettings.xml may override."""
    try:
        port = ET.parse(advancedsettings).findtext("jsonrpc/tcpport")
        return int(port) if port else DEFAULT_PORT
    except (OSError, ET.ParseError, ValueError):
        return DEFAULT_PORT


def needs_guard(build_version: str) -> bool:
    """Kodi 23 replaced the blocking send, so only older versions need the guard."""
    major = build_version.split(".", 1)[0]
    return major.isdigit() and int(major) < 23


def main() -> None:
    import xbmc
    import xbmcvfs

    def log(message: str, level: int) -> None:
        xbmc.log(f"[{SENDER}] {message}", level)

    if not needs_guard(xbmc.getInfoLabel("System.BuildVersion")) or not os.path.isdir("/proc/self/fd"):
        return
    port = json_rpc_port(xbmcvfs.translatePath("special://userdata/advancedsettings.xml"))
    log(f"watching JSON-RPC clients on port {port} for stalls", xbmc.LOGINFO)
    tracker = StallTracker(STALL_AFTER_S)
    monitor = xbmc.Monitor()
    while not monitor.waitForAbort(SCAN_INTERVAL_S):
        for client in tracker.update(list_clients(port), time.monotonic()):
            if shut_down(client.inode):
                log(f"dropped {client.peer}: {client.queued} bytes unread for {STALL_AFTER_S} s", xbmc.LOGWARNING)


if __name__ == "__main__":
    main()
