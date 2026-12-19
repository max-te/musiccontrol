import { describe, expect, it } from 'vitest';
import { MUSICCONTROL_ADDON_ID, type HelperReply } from '../../../src/lib/kodi/api/types';
import { FakeHelper, songEntry, type ServeOptions } from '../../helpers/fake-playlist-helper';
import { FakeRpc } from '../../helpers/fake-rpc';

function setup(options: ServeOptions = {}) {
  const rpc = new FakeRpc();
  const helper = new FakeHelper();
  helper.serve(rpc, options);
  const replies: HelperReply[] = [];
  rpc.on('Other.playlists', (data) => replies.push(data as HelperReply));
  const send = (...params: string[]) =>
    rpc.call('Addons.ExecuteAddon', { addonid: MUSICCONTROL_ADDON_ID, params });
  return { helper, replies, send };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const requests = (replies: readonly HelperReply[]) => replies.map((reply) => reply.request);

describe('FakeHelper.hold', () => {
  it('replies in request order when nothing is held', async () => {
    const { helper, replies, send } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    await send('read', 'a', 'P');
    await send('read', 'b', 'P');
    await tick();
    expect(requests(replies)).toEqual(['a', 'b']);
  });

  it('lets a later reply overtake a held one', async () => {
    const { helper, replies, send } = setup();
    helper.playlists.set('P', [songEntry(1), songEntry(2)]);
    const hold = helper.hold('read');
    await send('read', 'a', 'P');
    await send('move', 'b', 'P', '0', '1');
    await tick();
    expect(requests(replies)).toEqual(['b']);
    hold.release();
    await tick();
    expect(requests(replies)).toEqual(['b', 'a']);
  });

  it('sends the progress of a held read before its reply, on release', async () => {
    const { helper, replies, send } = setup({ progress: true });
    helper.playlists.set('P', [songEntry(1)]);
    const hold = helper.hold('read');
    await send('read', 'a', 'P');
    await tick();
    expect(replies).toEqual([]);
    hold.release();
    await tick();
    expect(replies.map((reply) => 'partial' in reply && reply.partial)).toEqual([
      true,
      true,
      false,
    ]);
    expect(requests(replies)).toEqual(['a', 'a', 'a']);
  });

  it('holds only the next reply to the command', async () => {
    const { helper, replies, send } = setup();
    helper.playlists.set('P', []);
    helper.hold('read').release();
    await send('read', 'a', 'P');
    await send('read', 'b', 'P');
    await tick();
    expect(requests(replies)).toEqual(['a', 'b']);
  });

  it('answers a held read with the playlist as it was when asked', async () => {
    const { helper, replies, send } = setup();
    helper.playlists.set('P', [songEntry(1), songEntry(2)]);
    const hold = helper.hold('read');
    await send('read', 'a', 'P');
    await send('remove', 'b', 'P', '0');
    hold.release();
    await tick();
    const read = replies.find((reply) => reply.request === 'a');
    expect(read?.ok && read.entries?.map((entry) => entry.file)).toEqual(['/m/1.mp3', '/m/2.mp3']);
  });
});
