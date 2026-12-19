import { describe, expect, it } from 'vitest';
import { MUSICCONTROL_ADDON_ID } from '../../../src/lib/kodi/api/types';
import cases from '../../fixtures/helper-protocol.json';
import { FakeHelper, type LibraryRecord } from '../../helpers/fake-playlist-helper';
import { FakeRpc } from '../../helpers/fake-rpc';

type ProtocolCase = {
  name: string;
  library?: LibraryRecord[];
  playlists: Record<string, string[]>;
  request: string[];
  messages: unknown[];
  after: Record<string, string[]>;
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('FakeHelper against the helper protocol cases', () => {
  it.each(cases.cases as ProtocolCase[])('$name', async (protocolCase) => {
    const rpc = new FakeRpc();
    const helper = new FakeHelper(protocolCase.library ?? (cases.library as LibraryRecord[]));
    for (const [name, files] of Object.entries(protocolCase.playlists)) {
      // Reads look the files up in the library, so the stored songs do not matter.
      helper.playlists.set(
        name,
        files.map((file) => ({ file, song: null })),
      );
    }
    helper.serve(rpc, { progress: true });
    const messages: unknown[] = [];
    rpc.on('Other.playlists', (data) => messages.push(data));

    await rpc.call('Addons.ExecuteAddon', {
      addonid: MUSICCONTROL_ADDON_ID,
      params: protocolCase.request,
    });
    await tick();

    expect(messages).toStrictEqual(protocolCase.messages);
    const after = Object.fromEntries(
      [...helper.playlists].map(([name, entries]) => [name, entries.map((entry) => entry.file)]),
    );
    expect(after).toStrictEqual(protocolCase.after);
  });
});
