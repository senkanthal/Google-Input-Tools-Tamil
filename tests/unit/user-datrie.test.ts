import {
  createSyntheticUserDATrie,
  decodeUserDATrieComponents,
  encodeUserDATrieComponents,
  readUserDATrieEntries,
} from '@research/native/user-datrie';
import { expect, test } from 'bun:test';

test('round-trips the framed DATrie components from a nonzero offset', () => {
  const components = createSyntheticUserDATrie();
  components.records.integrity = 0x0123456789abcdefn;
  const bytes = encodeUserDATrieComponents(components);
  const wrapped = new Uint8Array(bytes.length + 5);
  wrapped.set(bytes, 3);

  const { components: decoded, bytesRead } = decodeUserDATrieComponents(
    wrapped,
    3
  );
  const firstMarker = new TextDecoder().decode(bytes.subarray(0, 8));
  const indexStart = 32 + components.records.body.length;
  const trieStart = indexStart + 24 + components.index.body.length;
  expect(firstMarker).toBe('P-TABLE\0');
  expect(bytes.slice(8, 16)).toEqual(
    Uint8Array.of(0xef, 0xcd, 0xab, 0x89, 0x67, 0x45, 0x23, 0x01)
  );
  expect(
    new TextDecoder().decode(bytes.subarray(indexStart, indexStart + 8))
  ).toBe('P-TABLE\0');
  expect(
    new TextDecoder().decode(bytes.subarray(trieStart, trieStart + 8))
  ).toBe('DA-TRIE\0');
  expect(bytesRead).toBe(bytes.length);
  expect(encodeUserDATrieComponents(decoded)).toEqual(bytes);
});

test('uses byte-valued trie transitions and validates their record-index links', () => {
  const components = createSyntheticUserDATrie();
  const { trie } = components;
  const cells = new DataView(trie.body.buffer);
  const keys = [
    ['tamil', 0x2001],
    ['தமிழ்', 0x3001],
  ] as const;

  for (const [key, terminal] of keys) {
    let cell = 1;
    for (const byte of [...new TextEncoder().encode(key), 0]) {
      const next = cells.getInt32(cell * 8, true) + byte;
      expect(cells.getInt32(next * 8 + 4, true)).toBe(cell);
      cell = next;
    }
    expect(cells.getUint32(cell * 8, true)).toBe(terminal);
  }

  expect(readUserDATrieEntries(components)).toEqual([
    { source: 'tamil', target: 'தமிழ்', count: 7, isModified: true },
    { source: 'தமிழ்', target: 'tamil', count: 3, isModified: false },
  ]);

  new DataView(components.index.body.buffer).setUint32(8, 0x80000004, true);
  expect(() => readUserDATrieEntries(components)).toThrow(
    'index record offset'
  );
});

test('rejects invalid framing and trie free links', () => {
  const components = createSyntheticUserDATrie();
  const bytes = encodeUserDATrieComponents(components);
  expect(() => decodeUserDATrieComponents(bytes.subarray(0, -1))).toThrow(
    'truncated trie body'
  );

  bytes[7] = 1;
  expect(() => decodeUserDATrieComponents(bytes)).toThrow('records marker');
  expect(() => decodeUserDATrieComponents(bytes, -1)).toThrow(
    'component offset'
  );

  const cells = new DataView(components.trie.body.buffer);
  const firstFree = -cells.getInt32(4, true);
  cells.setInt32(firstFree * 8 + 4, -firstFree, true);
  expect(() => readUserDATrieEntries(components)).toThrow('trie free list');
});
