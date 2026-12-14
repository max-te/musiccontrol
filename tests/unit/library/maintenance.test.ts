import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vite-plus/test';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { LibraryMaintenanceStore } from '../../../src/lib/library/maintenance.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';

describe('LibraryMaintenanceStore', () => {
  let rpc: FakeRpc;
  let store: LibraryMaintenanceStore;
  let finished: Mock<() => void>;

  beforeEach(() => {
    rpc = new FakeRpc()
      .respond('Files.GetSources', { sources: [{ file: '/music/' }] })
      .respond('AudioLibrary.Scan', 'OK')
      .respond('AudioLibrary.Clean', 'OK');
    store = new LibraryMaintenanceStore(new KodiApi(rpc));
    store.start();
    finished = vi.fn<() => void>();
    store.onJobFinished(finished);
  });

  afterEach(() => {
    store.setPolling(false);
    vi.useRealTimers();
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
    expect(rpc.methods()).toEqual(['Files.GetSources', 'AudioLibrary.Scan']);
  });

  it('startClean() is ignored while a job runs', async () => {
    await store.startScan();
    await store.startClean();
    expect(rpc.methods()).toEqual(['Files.GetSources', 'AudioLibrary.Scan']);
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

  describe('resync() after a missed finish', () => {
    it('ends a clean when notifications may have been missed (reconnect or HTTP)', async () => {
      rpc.emit('AudioLibrary.OnCleanStarted', null);
      rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
      await store.resync({ missedNotifications: true });
      expect(store.status).toBe('idle');
      expect(finished).toHaveBeenCalledOnce();
    });

    it('keeps a clean while Kodi still reports scanning', async () => {
      rpc.emit('AudioLibrary.OnCleanStarted', null);
      rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': true });
      await store.resync({ missedNotifications: true });
      expect(store.status).toBe('cleaning');
    });
  });

  describe('grace window after starting a job', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
    });

    it('does not clear the optimistic status on a not-scanning resync within 5 s', async () => {
      await store.startScan();
      await vi.advanceTimersByTimeAsync(4_000);
      await store.resync();
      expect(store.status).toBe('scanning');
      await vi.advanceTimersByTimeAsync(1_500);
      await store.resync();
      expect(store.status).toBe('idle');
      expect(finished).toHaveBeenCalledOnce();
    });

    it('applies to a started clean too', async () => {
      await store.startClean();
      await store.resync({ missedNotifications: true });
      expect(store.status).toBe('cleaning');
      await vi.advanceTimersByTimeAsync(5_100);
      await store.resync({ missedNotifications: true });
      expect(store.status).toBe('idle');
    });
  });

  describe('setPolling()', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': false });
    });

    it('resyncs every 2 s while enabled and stops when disabled', async () => {
      store.setPolling(true);
      await vi.advanceTimersByTimeAsync(4_100);
      expect(rpc.methods().filter((m) => m === 'XBMC.GetInfoBooleans')).toHaveLength(2);
      store.setPolling(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(rpc.methods().filter((m) => m === 'XBMC.GetInfoBooleans')).toHaveLength(2);
    });

    it('finishes a scan or clean that never sends a notification (HTTP mode)', async () => {
      await store.startScan();
      store.setPolling(true);
      await vi.advanceTimersByTimeAsync(8_100);
      expect(store.status).toBe('idle');
      expect(finished).toHaveBeenCalledOnce();

      await store.startClean();
      await vi.advanceTimersByTimeAsync(8_100);
      expect(store.status).toBe('idle');
      expect(finished).toHaveBeenCalledTimes(2);
    });

    it('picks up a scan started elsewhere', async () => {
      rpc.respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': true });
      store.setPolling(true);
      await vi.advanceTimersByTimeAsync(2_100);
      expect(store.status).toBe('scanning');
    });

    it('survives a failing poll', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      rpc.respond('XBMC.GetInfoBooleans', () => {
        throw new Error('offline');
      });
      store.setPolling(true);
      await vi.advanceTimersByTimeAsync(2_100);
      expect(warn).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(6_000);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });
  });
});
