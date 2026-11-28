declare const artworkBrand: unique symbol;

/** Raw Kodi artwork reference (an image:// URL). Opaque outside this module. */
export type ArtworkRef = string & { readonly [artworkBrand]: 'ArtworkRef' };

export type Placeholder = { initials: string; hue: number };

export function toArtworkRef(raw: string | null | undefined): ArtworkRef | undefined {
  return raw ? (raw as ArtworkRef) : undefined;
}

/** httpBase is '' for same-origin, or e.g. 'http://pi:8080' when a host override is configured. */
export function artworkUrl(ref: ArtworkRef, httpBase: string): string {
  return `${httpBase}/image/${encodeURIComponent(ref)}`;
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function placeholderFor(title: string): Placeholder {
  const words = title
    .trim()
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/gu)?.join('') ?? '')
    .filter(Boolean);
  let initials: string;
  if (words.length >= 2) initials = `${words[0]!.charAt(0)}${words[1]!.charAt(0)}`;
  else if (words.length === 1) initials = words[0]!.slice(0, 2);
  else initials = '?';
  return { initials: initials.toLocaleUpperCase('de'), hue: fnv1a(title) % 360 };
}
