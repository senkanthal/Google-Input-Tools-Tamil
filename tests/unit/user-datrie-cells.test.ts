import {
  createSyntheticUserDATrie,
  readUserDATrieEntries,
} from '@research/native/user-datrie';
import { replayDATrieCellUpdates } from '@research/native/user-datrie-cells';
import { expect, test } from 'bun:test';

const entry = (source: string) => ({
  source,
  target: source,
  count: 1,
  isModified: true,
});

function inspectTrie(body: Uint8Array) {
  const fields = new DataView(body.buffer, body.byteOffset, body.byteLength);
  function base(cell: number) {
    return fields.getInt32(cell * 8, true);
  }
  function check(cell: number) {
    return fields.getInt32(cell * 8 + 4, true);
  }
  function freeCells() {
    const slots: number[] = [];
    let previous = 0;
    for (let current = -check(0); current !== 0; current = -check(current)) {
      expect(current).toBeGreaterThan(previous);
      expect(base(current)).toBe(-previous || 0);
      slots.push(current);
      previous = current;
    }
    expect(base(0)).toBe(-previous);
    return slots;
  }
  function sourceCell(source: string) {
    let cell = 1;
    for (const byte of new TextEncoder().encode(source)) {
      const child = base(cell) + byte;
      if (check(child) !== cell) return undefined;
      cell = child;
    }
    return cell;
  }
  return { base, check, freeCells, sourceCell };
}

function authoredLayout(
  sources: readonly string[],
  keyCount: number,
  occupied: readonly (readonly [cell: number, base: number, parent: number])[],
  size = 512
) {
  const rows = sources.map(entry);
  const components = createSyntheticUserDATrie(rows);
  const { trie } = components;
  const header = new DataView(trie.header.buffer);
  header.setUint32(8, keyCount, true);
  header.setUint32(12, size, true);
  trie.body = new Uint8Array(size * 8);
  const cells = new DataView(trie.body.buffer);
  const claimed = new Set<number>();
  for (const [cell, base, parent] of occupied) {
    cells.setInt32(cell * 8, base, true);
    cells.setInt32(cell * 8 + 4, parent, true);
    claimed.add(cell);
  }
  let previous = 0;
  for (let cell = 2; cell < size; cell++) {
    if (claimed.has(cell)) continue;
    cells.setInt32(cell * 8, -previous, true);
    cells.setInt32(previous * 8 + 4, -cell, true);
    previous = cell;
  }
  cells.setInt32(0, -previous, true);
  return { components, rows, trie, header };
}

test('deleting a prefix spelling frees only its terminal and can reuse that exact cell', () => {
  const rows = [entry('ka'), entry('kan')];
  const components = createSyntheticUserDATrie(rows);
  const { trie } = components;
  const originalBody = trie.body.slice();
  const originalHeader = trie.header.slice();
  const columns = inspectTrie(trie.body);
  const updates = replayDATrieCellUpdates(trie);
  const shared = columns.sourceCell('ka')!;
  const terminal = columns.base(shared);
  const descendant = columns.sourceCell('kan');
  const originalRange = columns.base(terminal);

  expect(updates.deleteKey('ka')).toBe(true);
  expect(updates.deleteKey('ka')).toBe(false);
  expect(columns.sourceCell('ka')).toBe(shared);
  expect(columns.sourceCell('kan')).toBe(descendant);
  expect(columns.freeCells()).toContain(terminal);

  expect(updates.writeTerminal('ka', originalRange)).toBe(true);
  expect(columns.check(terminal)).toBe(shared);
  expect(trie.header).toEqual(originalHeader);
  expect(trie.body).toEqual(originalBody);
  expect(readUserDATrieEntries(components)).toEqual(rows);
});

test('pruning a leaf key frees its suffix in sorted cell order and preserves its sibling', () => {
  const components = createSyntheticUserDATrie([entry('kan'), entry('kat')]);
  const { trie } = components;
  const columns = inspectTrie(trie.body);
  const updates = replayDATrieCellUpdates(trie);
  const leaf = columns.sourceCell('kan')!;
  const terminal = columns.base(leaf);
  const sibling = columns.sourceCell('kat');
  const prefix = columns.sourceCell('ka');
  const expected = columns
    .freeCells()
    .concat(leaf, terminal)
    .sort((left, right) => left - right);
  expect(updates.deleteKey('kan')).toBe(true);
  expect(columns.freeCells()).toEqual(expected);
  expect(columns.sourceCell('kan')).toBeUndefined();
  expect(columns.sourceCell('kat')).toBe(sibling);
  expect(columns.sourceCell('ka')).toBe(prefix);
  expect(new DataView(trie.header.buffer).getUint32(8, true)).toBe(1);

  expect(updates.deleteKey('kat')).toBe(true);
  expect(columns.check(1)).toBe(1);
  expect(columns.freeCells()).toHaveLength(254);
});

test('rewriting an existing terminal changes only its unsigned payload', () => {
  const { trie } = createSyntheticUserDATrie([entry('ka')]);
  const columns = inspectTrie(trie.body);
  const terminal = columns.base(columns.sourceCell('ka')!);
  const expectedBody = trie.body.slice();
  const expectedHeader = trie.header.slice();
  const range = 0xfffff001;
  new DataView(expectedBody.buffer).setUint32(terminal * 8, range, true);
  expect(replayDATrieCellUpdates(trie).writeTerminal('ka', range)).toBe(true);
  expect(trie.header).toEqual(expectedHeader);
  expect(trie.body).toEqual(expectedBody);
});

test('a collision tie relocates the competing parent and resumes at the moved insertion node', () => {
  const { components, rows, trie, header } = authoredLayout(
    ['ab', 'ac', 'abc'],
    2,
    [
      [1, 10, 1],
      [107, 20, 1], // a
      [118, 20, 107], // ab
      [119, 30, 107], // ac, currently occupying the cell needed for abc
      [20, 0x2001, 118],
      [30, 0x3001, 119],
    ]
  );
  const columns = inspectTrie(trie.body);
  expect(replayDATrieCellUpdates(trie).writeTerminal('abc', 0x4001)).toBe(true);
  expect(columns.base(107)).toBe(1);
  expect(columns.sourceCell('ab')).toBe(99);
  expect(columns.sourceCell('ac')).toBe(100);
  expect(columns.check(20)).toBe(99);
  expect(columns.check(30)).toBe(100);
  expect(columns.sourceCell('abc')).toBe(119);
  expect(columns.check(119)).toBe(99);
  expect(columns.freeCells()).toContain(118);
  expect(header.getUint32(8, true)).toBe(3);
  expect(header.getUint32(12, true)).toBe(512);
  expect(readUserDATrieEntries(components)).toEqual(rows);
});

test('a strictly smaller insertion group moves and rewires its existing descendants', () => {
  const { components, rows, trie } = authoredLayout(
    ['a', 'ab', 'b', 'bd', 'be', 'bf', 'ac'],
    6,
    [
      [1, 10, 1],
      [107, 20, 1], // a
      [108, 19, 1], // b
      [118, 30, 107], // ab
      [119, 40, 108], // bd, currently occupying the cell needed for ac
      [120, 50, 108], // be
      [121, 60, 108], // bf
      [20, 0x2001, 107],
      [30, 0x3001, 118],
      [19, 0x4001, 108],
      [40, 0x5001, 119],
      [50, 0x6001, 120],
      [60, 0x7001, 121],
    ]
  );
  const columns = inspectTrie(trie.body);
  expect(replayDATrieCellUpdates(trie).writeTerminal('ac', 0x8001)).toBe(true);
  expect(columns.base(107)).toBe(2);
  expect(columns.sourceCell('ab')).toBe(100);
  expect(columns.check(30)).toBe(100);
  expect(columns.sourceCell('ac')).toBe(101);
  expect(columns.sourceCell('bd')).toBe(119);
  expect(columns.freeCells()).toContain(20);
  expect(columns.freeCells()).toContain(118);
  expect(readUserDATrieEntries(components)).toEqual(rows);
});

test('a collision leaves the root group in place even if moving it would win the tie', () => {
  const { components, rows, trie } = authoredLayout(['a', 'b', 'ac'], 2, [
    [1, 10, 1],
    [107, 9, 1], // a
    [108, 19, 1], // b, currently occupying the cell needed for ac
    [9, 0x2001, 107],
    [19, 0x3001, 108],
  ]);
  const columns = inspectTrie(trie.body);
  expect(replayDATrieCellUpdates(trie).writeTerminal('ac', 0x4001)).toBe(true);
  expect(columns.base(1)).toBe(10);
  expect(columns.base(107)).toBe(2);
  expect(columns.sourceCell('ac')).toBe(101);
  expect(columns.sourceCell('b')).toBe(108);
  expect(columns.freeCells()).toContain(9);
  expect(readUserDATrieEntries(components)).toEqual(rows);
});

test('an edge at the logical extent grows by 256 and unlinks its claimed cell from the new free tail', () => {
  const { components, rows, trie, header } = authoredLayout(
    ['a', 'b'],
    1,
    [
      [1, 158, 1],
      [255, 2, 1], // a
      [2, 0x2001, 255],
    ],
    256
  );
  expect(replayDATrieCellUpdates(trie).writeTerminal('b', 0x3001)).toBe(true);
  const columns = inspectTrie(trie.body);
  expect(columns.sourceCell('a')).toBe(255);
  expect(columns.sourceCell('b')).toBe(256);
  expect(columns.check(254)).toBe(-257);
  expect(columns.base(257)).toBe(-254);
  expect(columns.freeCells()).toHaveLength(506);
  expect(columns.freeCells().at(-1)).toBe(511);
  expect(header.getUint32(12, true)).toBe(512);
  expect(trie.body).toHaveLength(512 * 8);
  expect(readUserDATrieEntries(components)).toEqual(rows);
});

test('base search grows for byte-range headroom even when the new edges fit', () => {
  const { components, rows, trie, header } = authoredLayout(
    ['a', 'b'],
    1,
    [
      [1, 10, 1],
      [107, 2, 1], // a
      [2, 0x2001, 107],
    ],
    256
  );
  expect(replayDATrieCellUpdates(trie).writeTerminal('b', 0x3001)).toBe(true);
  const columns = inspectTrie(trie.body);
  expect(columns.sourceCell('b')).toBe(108);
  expect(columns.base(108)).toBe(3);
  expect(columns.freeCells().slice(-257)).toEqual(
    Array.from({ length: 257 }, (_, index) => 255 + index)
  );
  expect(header.getUint32(12, true)).toBe(512);
  expect(readUserDATrieEntries(components)).toEqual(rows);
});
