import type { Breadcrumb, MusicSource } from './types';

const PLAYLIST_EXTENSIONS = ['.m3u', '.m3u8', '.pls', '.xsp', '.cue'];

function stripTrailingSeparators(path: string): string {
  let end = path.length;
  while (end > 0 && (path[end - 1] === '/' || path[end - 1] === '\\')) end--;
  return path.slice(0, end);
}

function separatorOf(path: string): '/' | '\\' {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/';
}

function lastSeparatorIndex(path: string): number {
  return Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
}

export function basename(path: string): string {
  const trimmed = stripTrailingSeparators(path);
  if (!trimmed) return path;
  const idx = lastSeparatorIndex(trimmed);
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

export function directoryOf(filePath: string): string | null {
  if (!filePath) return null;
  const trimmed = stripTrailingSeparators(filePath);
  const idx = lastSeparatorIndex(trimmed);
  if (idx < 0) return null;
  return trimmed.slice(0, idx + 1);
}

export function sameFolderPath(a: string, b: string): boolean {
  return stripTrailingSeparators(a) === stripTrailingSeparators(b);
}

export function isPlaylistFile(path: string): boolean {
  if (path.endsWith('/') || path.endsWith('\\')) return false;
  const lower = basename(path).toLowerCase();
  return PLAYLIST_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function matchingSource(path: string, sources: readonly MusicSource[]): MusicSource | null {
  const target = stripTrailingSeparators(path);
  let best: MusicSource | null = null;
  let bestLen = -1;
  for (const source of sources) {
    const base = stripTrailingSeparators(source.path);
    if (!base) continue;
    if (target === base) {
      if (base.length > bestLen) {
        best = source;
        bestLen = base.length;
      }
      continue;
    }
    const next = target[base.length];
    if (target.startsWith(base) && (next === '/' || next === '\\') && base.length > bestLen) {
      best = source;
      bestLen = base.length;
    }
  }
  return best;
}

export function parentFolder(path: string, sources: readonly MusicSource[]): string | null {
  const source = matchingSource(path, sources);
  if (!source) return null;
  if (sameFolderPath(path, source.path)) return null;
  return directoryOf(path);
}

export function breadcrumbsFor(
  path: string,
  sources: readonly MusicSource[],
  rootLabel: string,
): Breadcrumb[] {
  const source = matchingSource(path, sources);
  if (!source) return [{ label: path, path }];

  const base = stripTrailingSeparators(source.path);
  const target = stripTrailingSeparators(path);
  const sep = separatorOf(source.path);
  const crumbs: Breadcrumb[] = [
    { label: rootLabel, path: null },
    { label: source.label, path: source.path },
  ];
  if (target === base) return crumbs;

  const relative = target.slice(base.length + 1);
  const parts = relative.split(/[/\\]/).filter(Boolean);
  let current = base;
  for (const part of parts) {
    current = `${current}${sep}${part}`;
    crumbs.push({ label: part, path: `${current}${sep}` });
  }
  return crumbs;
}
