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

test('reads multiple targets and shared prefixes across native free index ranges', () => {
  const first = { source: 'ka', target: 'க', count: 10, isModified: true };
  const second = { source: 'ka', target: 'கா', count: 6, isModified: true };
  const longer = { source: 'kal', target: 'கல்', count: 4, isModified: true };
  const later = { source: 'kam', target: 'கம்', count: 2, isModified: false };
  const components = createSyntheticUserDATrie([
    first,
    second,
    null,
    longer,
    null,
    null,
    later,
    null,
    null,
    null,
    null,
  ]);
  const index = new DataView(components.index.body.buffer);
  expect(index.getUint32(0, true)).toBe(0x12);
  expect(index.getUint32(4, true)).toBe(9);
  expect(index.getUint32(4 * 4, true)).toBe(0x19);
  expect(index.getUint32(6 * 4, true)).toBe(0x26);
  expect(index.getUint32(7 * 4, true)).toBe(4);
  expect(index.getUint32(9 * 4, true)).toBe(3);
  expect(index.getUint32(11 * 4, true)).toBe(4);

  // The unassigned bytes in the free run are preserved.
  index.setUint32(12 * 4, 0x1234, true);
  const bytes = encodeUserDATrieComponents(components);
  const { components: decoded } = decodeUserDATrieComponents(bytes);
  expect(readUserDATrieEntries(decoded)).toEqual([
    first,
    second,
    longer,
    later,
  ]);
  expect(encodeUserDATrieComponents(decoded)).toEqual(bytes);
});

test('rejects bad index free runs before reading their packed records', () => {
  const row = { source: 'ka', target: 'க', count: 1, isModified: false };
  const make = () =>
    createSyntheticUserDATrie([
      row,
      null,
      null,
      null,
      { ...row, source: 'kal' },
    ]);

  const cycle = make();
  new DataView(cycle.index.body.buffer).setUint32(3 * 4, 3 * 4 + 3, true);
  expect(() => readUserDATrieEntries(cycle)).toThrow(
    'index free range descriptor'
  );

  const length = make();
  new DataView(length.index.body.buffer).setUint32(5 * 4, 5, true);
  expect(() => readUserDATrieEntries(length)).toThrow(
    'index free range bounds'
  );

  const orphan = make();
  new DataView(orphan.index.body.buffer).setUint32(0, 2, true);
  expect(() => readUserDATrieEntries(orphan)).toThrow(
    'index slot outside the free ranges'
  );

  const active = make();
  new DataView(active.index.body.buffer).setUint32(4 * 4, 0x80000000, true);
  expect(() => readUserDATrieEntries(active)).toThrow(
    'active index slot inside a free range'
  );
});

test('rejects a disconnected cycle even without a terminal on that branch', () => {
  const components = createSyntheticUserDATrie();
  const cells = new DataView(components.trie.body.buffer);
  const first = -cells.getInt32(4, true);
  const second = -cells.getInt32(first * 8 + 4, true);
  const after = -cells.getInt32(second * 8 + 4, true);
  cells.setInt32(4, -after, true);
  cells.setInt32(after * 8, 0, true);
  cells.setInt32(first * 8, 1, true);
  cells.setInt32(first * 8 + 4, second, true);
  cells.setInt32(second * 8, 1, true);
  cells.setInt32(second * 8 + 4, first, true);
  expect(() => readUserDATrieEntries(components)).toThrow('trie cell ancestry');
});

test('accepts a 64-byte trie key and its separate terminal link', () => {
  const row = {
    source: 'a'.repeat(64),
    target: 'ஆ',
    count: 1,
    isModified: false,
  };
  expect(readUserDATrieEntries(createSyntheticUserDATrie([row]))).toEqual([
    row,
  ]);
  expect(() =>
    createSyntheticUserDATrie([{ ...row, source: row.source + 'a' }])
  ).toThrow('synthetic entry fields');
});
