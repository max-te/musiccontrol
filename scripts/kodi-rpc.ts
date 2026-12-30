// Minimal helpers for talking to a Kodi instance from Node scripts (global fetch + WebSocket).
const HTTP_URL = process.env.KODI_URL ?? 'http://localhost:8080';
const WS_URL = process.env.KODI_WS_URL ?? 'ws://localhost:9090/jsonrpc';
let nextId = 1;

export async function rpc(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  const response = await fetch(`${HTTP_URL}/jsonrpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}

export async function waitForKodi(timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await rpc('JSONRPC.Ping');
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        throw new Error(`Kodi not reachable at ${HTTP_URL}: ${(error as Error).message}`, {
          cause: error,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function openSocket(): Promise<WebSocket> {
  const ws = new WebSocket(WS_URL);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error(`WebSocket ${WS_URL} failed`)), {
      once: true,
    });
  });
  return ws;
}

/** Resolve with the first notification named `method` that `accepts` (default: any). */
function nextNotification(
  ws: WebSocket,
  method: string,
  accepts: (data: unknown) => boolean = () => true,
): Promise<unknown> {
  return new Promise((resolve) => {
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as {
        method?: string;
        params?: { data?: unknown };
      };
      if (message.method !== method) return;
      const data = message.params?.data ?? null;
      if (accepts(data)) resolve(data);
    });
  });
}

/** Open a WebSocket and resolve `received` with the data of the first notification named `method`. */
export async function listen(
  method: string,
): Promise<{ received: Promise<unknown>; close: () => void }> {
  const ws = await openSocket();
  return { received: nextNotification(ws, method), close: () => ws.close() };
}

export function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms waiting for ${what}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Encodes a helper argument like the app's PlaylistService does, because Kodi splits
 * ExecuteAddon arguments at commas.
 */
function encodeArgument(argument: string): string {
  return encodeURIComponent(argument).replaceAll('%3A', ':').replaceAll('%2F', '/');
}

/** Run the playlist helper and resolve with the data of its matching `Other.playlists` reply. */
export async function callHelper(command: string, ...args: string[]): Promise<unknown> {
  const request = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const ws = await openSocket();
  try {
    const reply = nextNotification(ws, 'Other.playlists', (data) => {
      if (!data || typeof data !== 'object') return false;
      const record = data as { request?: unknown; partial?: unknown };
      return record.request === request && !record.partial;
    });
    ws.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: nextId++,
        method: 'Addons.ExecuteAddon',
        params: {
          addonid: 'webinterface.musiccontrol',
          params: [command, request, ...args.map(encodeArgument)],
        },
      }),
    );
    return await withTimeout(reply, 10_000, `playlist helper reply to "${command}"`);
  } finally {
    ws.close();
  }
}
