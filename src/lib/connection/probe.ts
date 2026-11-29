import { JsonRpcClient } from '../kodi/rpc/client';
import { HttpTransport } from '../kodi/rpc/http-transport';
import type { RpcCaller } from '../kodi/rpc/types';

type ApplicationInfo = {
  name: string;
  version: { major: number; minor: number; tag: string };
};

export async function describeKodi(rpc: RpcCaller): Promise<string> {
  const info = await rpc.call<ApplicationInfo>('Application.GetProperties', {
    properties: ['name', 'version'],
  });
  const tag = info.version.tag && info.version.tag !== 'stable' ? ` ${info.version.tag}` : '';
  return `${info.name} ${info.version.major}.${info.version.minor}${tag}`;
}

/** Test a Kodi address without touching the app's live connection. */
export async function probeKodi(httpRpcUrl: string, fetchImpl?: typeof fetch): Promise<string> {
  const transport = new HttpTransport(httpRpcUrl, { fetchImpl });
  await transport.connect();
  const client = new JsonRpcClient({ timeoutMs: 4000 });
  client.attach(transport);
  try {
    return await describeKodi(client);
  } finally {
    client.detach();
    transport.close();
  }
}
