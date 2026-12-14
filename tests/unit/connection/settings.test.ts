import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  CONNECTION_STORAGE_KEY,
  loadOverrides,
  saveOverrides,
} from '../../../src/lib/connection/settings';

describe('connection settings', () => {
  beforeEach(() => localStorage.clear());

  it('returns empty overrides when nothing is stored', () => {
    expect(loadOverrides(localStorage)).toEqual({});
  });

  it('round-trips overrides', () => {
    saveOverrides(localStorage, { host: 'pi', httpPort: 8080, wsPort: 9090 });
    expect(loadOverrides(localStorage)).toEqual({ host: 'pi', httpPort: 8080, wsPort: 9090 });
  });

  it('drops invalid fields and survives garbage', () => {
    localStorage.setItem(CONNECTION_STORAGE_KEY, '{"host":5,"httpPort":"x","wsPort":70000}');
    expect(loadOverrides(localStorage)).toEqual({});
    localStorage.setItem(CONNECTION_STORAGE_KEY, 'not json');
    expect(loadOverrides(localStorage)).toEqual({});
  });

  it('removes the key when saving empty overrides', () => {
    saveOverrides(localStorage, { host: 'pi' });
    saveOverrides(localStorage, {});
    expect(localStorage.getItem(CONNECTION_STORAGE_KEY)).toBeNull();
  });
});
