import type { MirrorStore } from '../../src/lib/mirror/store';
import type { MirrorData } from '../../src/lib/mirror/types';

/** MirrorStore without IndexedDB, for MirrorSync tests. */
export class MemoryMirrorStore implements MirrorStore {
  data: MirrorData | null;
  failWrites = false;
  writes = 0;

  constructor(data: MirrorData | null = null) {
    this.data = data;
  }

  async load(): Promise<MirrorData | null> {
    return this.data ? structuredClone(this.data) : null;
  }

  async replace(data: MirrorData): Promise<void> {
    if (this.failWrites) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    this.writes++;
    this.data = structuredClone(data);
  }
}
