// Minimal helpers for talking to a Kodi instance from Node scripts (Node >= 22: global fetch + WebSocket).
const HTTP_URL = process.env.KODI_URL ?? 'http://localhost:8080';
const WS_URL = process.env.KODI_WS_URL ?? 'ws://localhost:9090/jsonrpc';
let nextId = 1;

/**
 * @param {string} method
 * @param {Record<string, unknown>} [params]
 * @returns {Promise<any>}
 */
export async function rpc(method, params = {}) {
  const response = await fetch(`${HTTP_URL}/jsonrpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}

/** @param {number} [timeoutMs] */
export async function waitForKodi(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await rpc('JSONRPC.Ping');
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        throw new Error(
          `Kodi not reachable at ${HTTP_URL}: ${/** @type {Error} */ (error).message}`,
          { cause: error },
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

/** @returns {Promise<WebSocket>} */
async function openSocket() {
  const ws = new WebSocket(WS_URL);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error(`WebSocket ${WS_URL} failed`)), {
      once: true,
    });
  });
  return ws;
}

/**
 * Resolve with the first notification named `method` that `accepts` (default: any).
 * @param {WebSocket} ws
 * @param {string} method
 * @param {(data: any) => boolean} [accepts]
 * @returns {Promise<any>}
 */
function nextNotification(ws, method, accepts = () => true) {
  return new Promise((resolve) => {
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method !== method) return;
      const data = message.params?.data ?? null;
      if (accepts(data)) resolve(data);
    });
  });
}

/**
 * Open a WebSocket and resolve `received` with the data of the first notification named `method`.
 * @param {string} method
 * @returns {Promise<{ received: Promise<unknown>, close: () => void }>}
 */
export async function listen(method) {
  const ws = await openSocket();
  return { received: nextNotification(ws, method), close: () => ws.close() };
}

/**
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} what
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms, what) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms waiting for ${what}`)), ms);
  });
  return /** @type {Promise<T>} */ (Promise.race([promise, timeout])).finally(() =>
    clearTimeout(timer),
  );
}

/**
 * Encodes a helper argument like the app's PlaylistService does, because Kodi splits
 * ExecuteAddon arguments at commas.
 * @param {string} argument
 */
function encodeArgument(argument) {
  return encodeURIComponent(argument).replaceAll('%3A', ':').replaceAll('%2F', '/');
}

/**
 * Run the playlist helper and resolve with the data of its matching `Other.playlists` reply.
 * @param {string} command
 * @param {...string} args
 * @returns {Promise<any>}
 */
export async function callHelper(command, ...args) {
  const request = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const ws = await openSocket();
  try {
    const reply = nextNotification(
      ws,
      'Other.playlists',
      (data) => data?.request === request && !data.partial,
    );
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
