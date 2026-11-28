import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { LibraryMaintenanceStore } from '../../../src/lib/library/maintenance.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';

describe('LibraryMaintenanceStore', () => {
  let rpc: FakeRpc;
  let store: LibraryMaintenanceStore;
  let finished: Mock<() => void>;

  beforeEach(() => {
    rpc = new FakeRpc().respond('AudioLibrary.Scan', 'OK').respond('AudioLibrary.Clean', 'OK');
    store = new LibraryMaintenanceStore(new KodiApi(rpc));
    store.start();
    finished = vi.fn<() => void>();
    store.onJobFinished(finished);
  });

  it('follows scan notifications, including jobs started elsewhere', () => {
    rpc.emit('AudioLibrary.OnScanStarted', null);
    expect(store.status).toBe('scanning');
    expect(store.busy).toBe(true);
    rpc.emit('AudioLibrary.OnScanFinished', null);
    expect(store.status).toBe('idle');
    expect(finished).toHaveBeenCalledOnce();
  });

  it('follows clean notifications', () => {
    rpc.emit('AudioLibrary.OnCleanStarted', null);
    expect(store.status).toBe('cleaning');
    rpc.emit('AudioLibrary.OnCleanFinished', null);
    expect(store.status).toBe('idle');
    expect(finished).toHaveBeenCalledOnce();
  });

  it('startScan() sets scanning optimistically and calls AudioLibrary.Scan', async () => {
    await store.startScan();
    expect(store.status).toBe('scanning');
    expect(rpc.methods()).toEqual(['AudioLibrary.Scan']);
  });

  it('startClean() is ignored while a job runs', async () => {
    await store.startScan();
    await store.startClean();
    expect(rpc.methods()).toEqual(['AudioLibrary.Scan']);
  });

  it('reverts to idle and rethrows when the request fails', async () => {
    rpc.respond('AudioLibrary.Clean', () => {
      throw new Error('denied');
    });
    await expect(store.startClean()).rejects.toThrow('denied');
    expect(store.status).toBe('idle');
  });

  it('resync() detects a running scan', async () => {
    rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': true });
    await store.resync();
    expect(store.status).toBe('scanning');
  });

  it('resync() ends a scan that finished while disconnected and notifies', async () => {
    rpc.emit('AudioLibrary.OnScanStarted', null);
    rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
    await store.resync();
    expect(store.status).toBe('idle');
    expect(finished).toHaveBeenCalledOnce();
  });

  it('resync() keeps a known clean (Kodi has no info boolean for it)', async () => {
    rpc.emit('AudioLibrary.OnCleanStarted', null);
    rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
    await store.resync();
    expect(store.status).toBe('cleaning');
  });
});
