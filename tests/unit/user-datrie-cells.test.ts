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
