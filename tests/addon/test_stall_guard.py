import os
import socket
import sys
import threading

import pytest

import stall_guard
from stall_guard import Client, StallTracker

# /proc/net/tcp rows: 127.0.0.1:9090 to 192.168.1.20:51000, established, 0x4000 bytes queued
TCP = """\
  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000:2382 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 101 1 0000000000000000 100 0 0 10 0
   1: 0100007F:2382 1401A8C0:C738 01 00004000:00000000 04:00000200 00000000  1000        0 102 1 0000000000000000 20 4 30 10 -1
   2: 0100007F:1F90 1401A8C0:C739 01 00000100:00000000 01:00000020 00000000  1000        0 103 1 0000000000000000 20 4 30 10 -1
   3: 0100007F:2382 1401A8C0:C73A 06 00000000:00000000 03:00000100 00000000     0        0 0 3 0000000000000000
"""
# /proc/net/tcp6 row: [::ffff:192.168.1.21]:9090 to [::ffff:192.168.1.30]:52000, established, idle
TCP6 = """\
  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0000000000000000FFFF00001501A8C0:2382 0000000000000000FFFF00001E01A8C0:CB20 01 00000000:00000000 00:00000000 00000000  1000        0 104 1 0000000000000000 20 4 30 10 -1
"""


def client(inode=7, queued=4096):
    return Client(inode=inode, peer="192.168.1.20:51000", queued=queued)


class TestStallTracker:
    def test_reports_a_client_whose_queue_has_not_moved_for_the_whole_period(self):
        tracker = StallTracker(stall_after=15)
        assert tracker.update([client()], now=0) == []
        assert tracker.update([client()], now=14) == []
        assert tracker.update([client()], now=15) == [client()]

    def test_ignores_a_slow_client_whose_queue_keeps_changing(self):
        tracker = StallTracker(stall_after=15)
        for now, queued in [(0, 4096), (5, 8192), (10, 4096), (15, 6000), (20, 6000)]:
            assert tracker.update([client(queued=queued)], now=now) == []

    def test_ignores_an_idle_client(self):
        tracker = StallTracker(stall_after=15)
        assert tracker.update([client(queued=0)], now=0) == []
        assert tracker.update([client(queued=0)], now=30) == []

    def test_restarts_the_period_after_the_queue_drains(self):
        tracker = StallTracker(stall_after=15)
        tracker.update([client()], now=0)
        tracker.update([client(queued=0)], now=10)
        assert tracker.update([client()], now=15) == []
        assert tracker.update([client()], now=30) == [client()]

    def test_forgets_a_client_that_disappeared(self):
        tracker = StallTracker(stall_after=15)
        tracker.update([client()], now=0)
        tracker.update([], now=10)
        assert tracker.update([client()], now=15) == []

    def test_reports_a_client_again_only_after_another_full_period(self):
        tracker = StallTracker(stall_after=15)
        tracker.update([client()], now=0)
        assert tracker.update([client()], now=15) == [client()]
        assert tracker.update([client()], now=20) == []
        assert tracker.update([client()], now=30) == [client()]


class TestParseClients:
    def test_lists_established_connections_on_the_port(self):
        assert stall_guard.parse_clients(TCP, 9090) == [
            Client(inode=102, peer="192.168.1.20:51000", queued=0x4000),
        ]

    def test_decodes_ipv6_addresses(self):
        assert stall_guard.parse_clients(TCP6, 9090) == [
            Client(inode=104, peer="[::ffff:192.168.1.30]:52000", queued=0),
        ]


class TestJsonRpcPort:
    def test_defaults_to_9090_without_advancedsettings(self, tmp_path):
        assert stall_guard.json_rpc_port(str(tmp_path / "advancedsettings.xml")) == 9090

    def test_reads_the_port_from_advancedsettings(self, tmp_path):
        path = tmp_path / "advancedsettings.xml"
        path.write_text("<advancedsettings><jsonrpc><tcpport>9191</tcpport></jsonrpc></advancedsettings>")
        assert stall_guard.json_rpc_port(str(path)) == 9191

    def test_defaults_to_9090_when_advancedsettings_is_unreadable(self, tmp_path):
        path = tmp_path / "advancedsettings.xml"
        path.write_text("<advancedsettings><jsonrpc>")
        assert stall_guard.json_rpc_port(str(path)) == 9090


@pytest.mark.parametrize(
    ("version", "expected"),
    [("21.2 (21.2.0) Git:20250105-nogitfound", True), ("22.0-RC2 (21.90.802) Git:7897462f7c", True), ("23.0-ALPHA1 Git:abc", False), ("", False)],
)
def test_needs_guard_only_before_kodi_23(version, expected):
    assert stall_guard.needs_guard(version) is expected


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="reads /proc and relies on Linux shutdown semantics")
class TestOnRealSockets:
    """A server socket in this process plays Kodi; a client that stops reading plays the frozen browser."""

    @pytest.fixture
    def stalled(self):
        listener = socket.create_server(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        peer = socket.socket()
        peer.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
        peer.connect(("127.0.0.1", port))
        server_side, _ = listener.accept()
        server_side.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 4096)
        outcome = {}

        def send_until_blocked():
            try:
                server_side.sendall(b"x" * 4_000_000)
                outcome["result"] = "sent"
            except OSError as error:
                outcome["result"] = error

        sender = threading.Thread(target=send_until_blocked, daemon=True)
        sender.start()
        sender.join(timeout=0.5)
        assert sender.is_alive(), "the send should block on a peer that does not read"
        yield port, server_side, sender, outcome
        for sock in (peer, server_side, listener):
            sock.close()

    def test_lists_the_stalled_connection_with_its_queue(self, stalled):
        port, server_side, _, _ = stalled
        clients = stall_guard.list_clients(port)
        inode = os.fstat(server_side.fileno()).st_ino
        assert [c.inode for c in clients] == [inode]
        assert clients[0].queued > 0

    def test_shut_down_wakes_the_blocked_send_and_keeps_the_descriptor(self, stalled):
        _, server_side, sender, outcome = stalled
        assert stall_guard.shut_down(os.fstat(server_side.fileno()).st_ino) is True
        sender.join(timeout=2)
        assert not sender.is_alive()
        assert isinstance(outcome["result"], OSError)
        # The owner's descriptor stays open, so its own close later does not hit a reused number.
        os.fstat(server_side.fileno())

    def test_shut_down_returns_false_for_an_unknown_socket(self):
        assert stall_guard.shut_down(1) is False
