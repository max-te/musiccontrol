const encoder = new TextEncoder();

export function byteLength(text: string): number {
  return encoder.encode(text).length;
}

/** Percent-encodes a helper argument, because Kodi splits ExecuteAddon arguments at commas. */
export function encodeArgument(argument: string): string {
  return encodeURIComponent(argument).replaceAll('%3A', ':').replaceAll('%2F', '/');
}

/** 16 hex characters; `crypto.randomUUID` needs a secure context, which the LAN origin is not. */
export function randomRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Splits items into request batches whose encoded arguments stay within `budget` bytes. */
export function batchByByteBudget<T>(
  items: readonly T[],
  fileOf: (item: T) => string,
  budget: number,
): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let bytes = 0;
  for (const item of items) {
    // Count the comma separating this argument from the previous one.
    const size = byteLength(JSON.stringify(encodeArgument(fileOf(item)))) + 1;
    if (batch.length > 0 && bytes + size > budget) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(item);
    bytes += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}
