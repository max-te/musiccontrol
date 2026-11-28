const LEADING_ARTICLES = ['the ', 'die ', 'der ', 'das '];

export function sortKey(value: string): string {
  let key = value
    .trim()
    .toLocaleLowerCase('de')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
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
