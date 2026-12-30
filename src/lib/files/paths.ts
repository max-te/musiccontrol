import type { Breadcrumb, MusicSource } from './types';

const PLAYLIST_EXTENSIONS = ['.m3u', '.m3u8', '.pls', '.xsp', '.cue'];
const URL_ENCODED_SCHEME = /^(?:https?|davs?):\/\//i;
const ARCHIVE_SCHEME = /^(?:zip|rar|tar|gz|bz2|7z):\/\//i;
const MULTIPATH_SCHEME = /^multipath:\/\//i;

type ArchivePath = {
  /** Archive root URI including trailing slash, e.g. `zip://http%3a%2f%2f...zip/`. */
  prefix: string;
  /** Decoded path of the archive file itself. */
  inner: string;
  /** Entry path inside the archive without leading or trailing separators. */
  entry: string;
};

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseArchivePath(path: string): ArchivePath | null {
  const match = ARCHIVE_SCHEME.exec(path);
  if (!match) return null;
  const scheme = match[0];
  const rest = path.slice(scheme.length);
  const slash = rest.search(/[/\\]/);
  const encodedInner = slash >= 0 ? rest.slice(0, slash) : rest;
  const entry = slash >= 0 ? stripTrailingSeparators(rest.slice(slash + 1)) : '';
  return {
    prefix: `${scheme}${encodedInner}/`,
    inner: decodeSegment(encodedInner),
    entry,
  };
}

function stripTrailingSeparators(path: string): string {
  let end = path.length;
  while (end > 0 && (path[end - 1] === '/' || path[end - 1] === '\\')) end--;
  return path.slice(0, end);
}

function normalizeForComparison(path: string): string {
  if (!path) return '';
  const trimmed = stripTrailingSeparators(path);
  return trimmed || path[0]!;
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

export function displayName(path: string): string {
  const archive = parseArchivePath(path);
  if (archive) {
    return archive.entry ? basename(archive.entry) : displayName(archive.inner);
  }
  const name = basename(path);
  return URL_ENCODED_SCHEME.test(path) ? decodeSegment(name) : name;
}

export function directoryOf(filePath: string): string | null {
  if (!filePath) return null;
  const trimmed = stripTrailingSeparators(filePath);
  const idx = lastSeparatorIndex(trimmed);
  if (idx < 0) return null;
  const dir = trimmed.slice(0, idx + 1);
  // Do not step above a URI host to a bare scheme like "smb://".
  if (dir.endsWith('://')) return null;
  return dir;
}

export function sameFolderPath(a: string, b: string): boolean {
  return normalizeForComparison(a) === normalizeForComparison(b);
}

export function isPlaylistFile(path: string): boolean {
  if (path.endsWith('/') || path.endsWith('\\')) return false;
  const lower = basename(path).toLowerCase();
  return PLAYLIST_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isArchiveRoot(path: string): boolean {
  const archive = parseArchivePath(path);
  return archive !== null && archive.entry === '';
}

function matchingSource(path: string, sources: readonly MusicSource[]): MusicSource | null {
  const target = normalizeForComparison(path);
  let best: MusicSource | null = null;
  let bestLen = -1;
  for (const source of sources) {
    const base = normalizeForComparison(source.path);
    if (!base) continue;
    if (target === base) {
      if (base.length > bestLen) {
        best = source;
        bestLen = base.length;
      }
      continue;
    }
    const isRoot = base === '/' || base === '\\';
    const matches = isRoot
      ? target.startsWith(base)
      : target.startsWith(base) && (target[base.length] === '/' || target[base.length] === '\\');
    if (matches && base.length > bestLen) {
      best = source;
      bestLen = base.length;
    }
  }
  return best;
}

function expandSourcePaths(sources: readonly MusicSource[]): MusicSource[] {
  const expanded: MusicSource[] = [];
  for (const source of sources) {
    if (!MULTIPATH_SCHEME.test(source.path)) {
      expanded.push(source);
      continue;
    }
    const rest = stripTrailingSeparators(source.path.slice('multipath://'.length));
    for (const part of rest.split('/')) {
      if (!part) continue;
      expanded.push({ path: decodeSegment(part), label: source.label });
    }
  }
  return expanded;
}

export function isInsideMusicSource(path: string, sources: readonly MusicSource[]): boolean {
  const archive = parseArchivePath(path);
  return matchingSource(archive ? archive.inner : path, expandSourcePaths(sources)) !== null;
}

function commonDirectory(a: string, b: string, sep: '/' | '\\'): string {
  const partsA = normalizeForComparison(a).split(/[/\\]/);
  const partsB = normalizeForComparison(b).split(/[/\\]/);
  const limit = Math.min(partsA.length, partsB.length);
  let shared = 0;
  while (shared < limit && partsA[shared] === partsB[shared]) shared++;
  const joined = partsA.slice(0, shared).join(sep);
  if (!joined) return sep;
  return joined.endsWith(':') ? `${joined}${sep}` : `${joined}${sep}`;
}

/**
 * Derives actual library roots from configured music sources and indexed song files.
 * Kodi's `AudioLibrary.GetSources` includes unscanned `sources.xml` entries, so we drop
 * sources with zero indexed songs and narrow each remaining source to the deepest common
 * directory of its indexed songs (unwrapping archive URIs first).
 */
export function deriveLibraryRoots(
  sources: readonly MusicSource[],
  songFiles: readonly string[],
): MusicSource[] {
  const expanded = expandSourcePaths(sources);
  const lcaByPath = new Map<string, MusicSource>();
  for (const file of songFiles) {
    const archive = parseArchivePath(file);
    const target = archive ? archive.inner : file;
    const source = matchingSource(target, expanded);
    if (!source) continue;
    const dir = directoryOf(target);
    if (!dir) continue;
    const current = lcaByPath.get(source.path);
    const nextPath = current ? commonDirectory(current.path, dir, separatorOf(source.path)) : dir;
    // Never narrow below the source's own base or expand above it.
    const clamped = matchingSource(nextPath, [source]) ? nextPath : source.path;
    lcaByPath.set(source.path, { path: clamped, label: source.label });
  }
  return [...lcaByPath.values()];
}

export function parentFolder(path: string, sources: readonly MusicSource[]): string | null {
  const archive = parseArchivePath(path);
  if (archive) {
    if (!archive.entry) {
      const innerDir = directoryOf(archive.inner);
      return innerDir && matchingSource(innerDir, sources) ? innerDir : null;
    }
    const parentEntry = directoryOf(archive.entry);
    return parentEntry ? `${archive.prefix}${parentEntry}` : archive.prefix;
  }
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
  const archive = parseArchivePath(path);
  if (archive) {
    const innerDir = directoryOf(archive.inner);
    const crumbs: Breadcrumb[] =
      innerDir && matchingSource(innerDir, sources)
        ? breadcrumbsFor(innerDir, sources, rootLabel)
        : [{ label: rootLabel, path: null }];
    crumbs.push({ label: displayName(archive.inner), path: archive.prefix });
    if (archive.entry) {
      const parts = archive.entry.split(/[/\\]/).filter(Boolean);
      let current = archive.prefix;
      for (const part of parts) {
        current = `${current}${part}/`;
        crumbs.push({ label: part, path: current });
      }
    }
    return crumbs;
  }
  const source = matchingSource(path, sources);
  const encoded = URL_ENCODED_SCHEME.test(path);
  if (!source) return [{ label: encoded ? decodeSegment(path) : path, path }];

  const base = normalizeForComparison(source.path);
  const target = normalizeForComparison(path);
  const sep = separatorOf(source.path);
  const isRoot = base === '/' || base === '\\';
  const crumbs: Breadcrumb[] = [
    { label: rootLabel, path: null },
    { label: source.label, path: source.path },
  ];
  if (target === base) return crumbs;

  const relative = target.slice(isRoot ? 1 : base.length + 1);
  const parts = relative.split(/[/\\]/).filter(Boolean);
  let current = isRoot ? '' : base;
  for (const part of parts) {
    current = `${current}${sep}${part}`;
    crumbs.push({ label: encoded ? decodeSegment(part) : part, path: `${current}${sep}` });
  }
  return crumbs;
}
