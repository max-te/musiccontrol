const LEADING_ARTICLES = ['the ', 'die ', 'der ', 'das '];

/** Letters that NFD does not split into a base letter plus accent. */
const SPELLED_OUT: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd' };

/** Lower case without accents: what sorting and searching compare. */
export function foldText(value: string): string {
  return value
    .toLocaleLowerCase('de')
    .replace(/[ßæœøłđ]/g, (letter) => SPELLED_OUT[letter] ?? letter)
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

export function sortKey(value: string): string {
  let key = foldText(value.trim());
  for (const article of LEADING_ARTICLES) {
    if (key.startsWith(article) && key.length > article.length) {
      key = key.slice(article.length);
      break;
    }
  }
  return key;
}

export function indexLetter(key: string): string {
  const first = key.charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

export function compareKeys(a: string, b: string): number {
  return a.localeCompare(b, 'de');
}

/** For an A–Z scrubber: each index letter mapped to the id of the first item under it. */
export function firstByLetter<T, K>(
  sorted: readonly T[],
  key: (item: T) => string,
  id: (item: T) => K,
): Map<string, K> {
  const anchors = new Map<string, K>();
  for (const item of sorted) {
    const letter = indexLetter(key(item));
    if (!anchors.has(letter)) anchors.set(letter, id(item));
  }
  return anchors;
}
