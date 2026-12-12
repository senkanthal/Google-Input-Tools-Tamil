import type { UserDATrieComponents } from '@research/native/user-datrie';

/** Recreates the shape of an empty backend from the native initialization trace. */
export function createEmptyUserDATrie(): UserDATrieComponents {
  const recordsHeader = new Uint8Array(0x10);
  const records = new Uint8Array(8);
  new DataView(recordsHeader.buffer).setUint32(8, records.length, true);

  const indexHeader = new Uint8Array(8);
  const index = new Uint8Array(8);
  new DataView(indexHeader.buffer).setUint32(4, 2, true);
  new DataView(index.buffer).setUint32(0, 2, true);

  const trieHeader = new Uint8Array(0x218);
  const trieFields = new DataView(trieHeader.buffer);
  const size = 256;
  const trie = new Uint8Array(size * 8);
  const cells = new DataView(trie.buffer);
  const symbols = new Uint8Array(49);
  symbols.set(
    new TextEncoder().encode(
      "',-./0123456789;=[\\]`abcdefghijklmnopqrstuvwxyz|"
    ),
    1
  );

  trieFields.setUint32(4, 0x2a, true);
  trieFields.setUint32(12, size, true);
  trieFields.setUint32(16, symbols.length, true);
  trieHeader.set(symbols, 0x14);
  symbols.forEach((byte, ordinal) => {
    trieHeader[0x114 + byte] = ordinal;
  });

  function cell(index: number, base: number, check: number) {
    cells.setInt32(index * 8, base, true);
    cells.setInt32(index * 8 + 4, check, true);
  }

  cell(0, -(size - 1), -2);
  cell(1, 1, 1);
  for (let index = 2; index < size; index++) {
    cell(
      index,
      index === 2 ? 0 : -(index - 1),
      index === size - 1 ? 0 : -(index + 1)
    );
  }

  return {
    records: { integrity: 0n, header: recordsHeader, body: records },
    index: { integrity: 0n, header: indexHeader, body: index },
    trie: { integrity: 0n, header: trieHeader, body: trie },
  };
}
