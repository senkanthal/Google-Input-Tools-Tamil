export function createLookupFixture(): Uint8Array {
  return Uint8Array.of(10, 11, 10, 1, 97, 18, 1, 98, 29, 0, 0, 128, 63);
}

export function createIndexedDictionaryFixture({
  alphabet,
  blocks,
  recordCount,
  blockStride,
}: {
  alphabet: readonly string[];
  blocks: readonly (readonly number[])[];
  recordCount: number;
  blockStride: number;
}): Uint8Array {
  const encoder = new TextEncoder();
  const tokens = alphabet.map((token) => encoder.encode(token));
  if (tokens.length > 127 || tokens.some((token) => token.length > 127)) {
    throw new RangeError('Synthetic fixture tokens must fit one-byte varints');
  }
  const tokenTable = [tokens.length];
  for (const token of tokens) tokenTable.push(token.length, ...token);

  const headerAt = tokenTable.length;
  const indexAt = headerAt + 20;
  const recordsAt = indexAt + 4 * blocks.length;
  const bytes = new Uint8Array(
    recordsAt + blocks.reduce((size, block) => size + block.length, 0)
  );
  bytes.set(tokenTable);

  const view = new DataView(bytes.buffer);
  view.setUint32(headerAt, bytes.length - headerAt, true);
  view.setUint32(headerAt + 4, blocks.length, true);
  view.setUint32(headerAt + 8, blockStride, true);
  view.setUint32(headerAt + 12, recordCount, true);
  view.setInt32(headerAt + 16, -1, true);

  let at = recordsAt;
  blocks.forEach((block, index) => {
    view.setUint32(indexAt + index * 4, at - recordsAt, true);
    bytes.set(block, at);
    at += block.length;
  });
  return bytes;
}
