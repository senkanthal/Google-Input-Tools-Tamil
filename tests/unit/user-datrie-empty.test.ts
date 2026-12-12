import { readUserDATrieEntries } from '@research/native/user-datrie';
import { createEmptyUserDATrie } from '@research/native/user-datrie-empty';
import {
  decodeUserDATrieFile,
  encodeUserDATrieFile,
} from '@research/native/user-datrie-envelope';
import { expect, test } from 'bun:test';

test('round-trips a selector-one file with the native empty initialization shape', () => {
  const encoded = encodeUserDATrieFile(42n, createEmptyUserDATrie());
  const { components } = decodeUserDATrieFile(encoded);
  if (!components) throw new Error('Expected a serialized backend');
  const { records, index, trie } = components;
  expect(encoded.byteLength).toBe(2704);
  expect(records.header).toEqual(
    Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0)
  );
  expect(index.body).toEqual(Uint8Array.of(2, 0, 0, 0, 0, 0, 0, 0));

  const fields = new DataView(
    trie.header.buffer,
    trie.header.byteOffset,
    trie.header.byteLength
  );
  expect(fields.getUint32(4, true)).toBe(0x2a);
  expect(fields.getUint32(8, true)).toBe(0);
  expect(fields.getUint32(12, true)).toBe(256);
  expect(fields.getUint32(16, true)).toBe(49);
  expect(trie.header[0x114 + 0x2a]).toBe(0);
  expect(trie.header[0x114 + 0x3b]).toBe(16);
  expect(trie.header[0x114 + 0x61]).toBe(22);
  expect(trie.header[0x114 + 0x7c]).toBe(48);

  const cells = new DataView(
    trie.body.buffer,
    trie.body.byteOffset,
    trie.body.byteLength
  );
  const cell = (index: number) => [
    cells.getInt32(index * 8, true),
    cells.getInt32(index * 8 + 4, true),
  ];
  expect(cell(0)).toEqual([-255, -2]);
  expect(cell(1)).toEqual([1, 1]);
  expect(cell(2)).toEqual([0, -3]);
  expect(cell(255)).toEqual([-254, 0]);
  expect(readUserDATrieEntries(components)).toEqual([]);
  expect(encodeUserDATrieFile(42n, components)).toEqual(encoded);
});
