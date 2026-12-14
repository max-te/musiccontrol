export type NameProblem = 'empty' | 'separator' | 'dot' | 'taken';

/** `current` is the playlist being renamed; it may keep its own name. */
export function validateName(
  name: string,
  existing: readonly string[],
  current?: string,
): NameProblem | null {
  const trimmed = name.trim();
  if (trimmed === '') return 'empty';
  if (/[/\\]/.test(trimmed)) return 'separator';
  if (trimmed.startsWith('.')) return 'dot';
  const lower = trimmed.toLowerCase();
  const taken = existing.some((other) => other !== current && other.toLowerCase() === lower);
  return taken ? 'taken' : null;
}

export function nameFromFile(file: string): string {
  return baseName(file).replace(/\.m3u$/i, '');
}

export function baseName(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1);
}
