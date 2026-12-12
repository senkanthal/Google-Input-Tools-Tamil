import type { UserDATrieComponent } from '@research/native/user-datrie';

const root = 1;
const keyCountOffset = 8;
const cellCountOffset = 12;
const cellsPerGrowth = 256;
const forwardAlphabetOffset = 0x14;
const inverseAlphabetOffset = 0x114;
const encoder = new TextEncoder();

function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Cell mutation replay for valid authored components, using only the logical extent. */
export function replayDATrieCellUpdates(trie: UserDATrieComponent) {
  const header = dataView(trie.header);
  let cells = dataView(trie.body);
  let size = header.getUint32(cellCountOffset, true);
  const alphabet = trie.header.subarray(
    forwardAlphabetOffset,
    forwardAlphabetOffset + header.getUint32(16, true)
  );
  const base = (cell: number) => cells.getInt32(cell * 8, true);
  const check = (cell: number) => cells.getInt32(cell * 8 + 4, true);
  const setBase = (cell: number, value: number) =>
    cells.setInt32(cell * 8, value, true);
  const setCheck = (cell: number, value: number) =>
    cells.setInt32(cell * 8 + 4, value, true);
  const isFree = (cell: number) => base(cell) <= 0 && check(cell) <= 0;

  function sourceBytes(source: string): Uint8Array | undefined {
    const key = encoder.encode(source);
    if (
      !key.length ||
      key.some(
        (byte) => byte === 0 || !trie.header[inverseAlphabetOffset + byte]
      )
    )
      return undefined;
    return key;
  }

  function sourcePath(key: Uint8Array): number[] {
    const path = [root];
    for (const byte of key) {
      const parent = path.at(-1)!;
      const child = base(parent) + byte;
      if (child < 2 || child >= size || check(child) !== parent) return [];
      path.push(child);
    }
    return path;
  }

  function updateKeyCount(delta: 1 | -1) {
    header.setUint32(
      keyCountOffset,
      header.getUint32(keyCountOffset, true) + delta,
      true
    );
  }

  function release(cell: number) {
    let previous = cell - 1;
    while (!isFree(previous)) previous--;
    const next = -check(previous);
    setCheck(previous, -cell);
    setBase(next, -cell);
    setBase(cell, -previous);
    setCheck(cell, -next);
  }

  function claim(cell: number, parent: number) {
    const previous = -base(cell);
    const next = -check(cell);
    setCheck(previous, -next);
    setBase(next, -previous);
    setCheck(cell, parent);
  }

  function grow() {
    const start = size;
    size += cellsPerGrowth;
    const body = new Uint8Array(size * 8);
    body.set(trie.body);
    trie.body = body;
    cells = dataView(body);
    const tail = -base(0);
    setCheck(tail, -start);
    for (let cell = start; cell < size; cell++) {
      setBase(cell, -(cell === start ? tail : cell - 1));
      setCheck(cell, cell + 1 === size ? 0 : -(cell + 1));
    }
    setBase(0, -(size - 1));
    header.setUint32(cellCountOffset, size, true);
  }

  function findBase(anchor: number, labels: readonly number[]): number {
    let previous = 0;
    for (;;) {
      if (check(previous) === 0) grow();
      const candidate = -check(previous);
      previous = candidate;
      if (candidate <= anchor) continue;
      const proposed = candidate - anchor;
      // The native search reserves room for the full byte range before probing.
      while (proposed + 256 >= size - 1) grow();
      if (labels.every((label) => check(proposed + label) < 0)) return proposed;
    }
  }

  function childLabels(parent: number): number[] {
    const start = base(parent);
    const labels: number[] = [];
    if (start <= 0) return labels;
    for (const label of alphabet) {
      if (start + label >= size) break;
      if (check(start + label) === parent) labels.push(label);
    }
    return labels;
  }

  function relocate(
    parent: number,
    labels: readonly number[],
    newBase: number,
    insertionParent: number
  ): number {
    const oldBase = base(parent);
    let adjustedParent = insertionParent;
    for (const label of labels) {
      const oldChild = oldBase + label;
      const newChild = newBase + label;
      claim(newChild, parent);
      const childBase = base(oldChild);
      if (childBase > 0) {
        for (const label of alphabet) {
          const grandchild = childBase + label;
          if (grandchild < size && check(grandchild) === oldChild) {
            setCheck(grandchild, newChild);
          }
        }
      }
      if (oldChild === insertionParent) adjustedParent = newChild;
      release(oldChild);
      setBase(newChild, childBase);
    }
    setBase(parent, newBase);
    return adjustedParent;
  }

  function claimEdge(parent: number, label: number): number {
    const competing = check(base(parent) + label);
    if (competing > 0) {
      const labels = childLabels(parent);
      const competingLabels = childLabels(competing);
      if (
        competing === root ||
        (parent !== root && labels.length + 1 < competingLabels.length)
      ) {
        relocate(parent, labels, findBase(label, labels), parent);
      } else {
        const anchor = competingLabels.at(-1)!;
        const newBase = findBase(anchor, competingLabels.slice(0, -1));
        parent = relocate(competing, competingLabels, newBase, parent);
      }
    }
    const child = base(parent) + label;
    claim(child, parent);
    return child;
  }

  return {
    deleteKey(source: string): boolean {
      const key = sourceBytes(source);
      if (!key) return false;
      const path = sourcePath(key);
      const parent = path.at(-1);
      if (parent === undefined) return false;
      const terminal = base(parent);
      if (terminal < 2 || terminal >= size || check(terminal) !== parent)
        return false;
      release(terminal);
      updateKeyCount(-1);
      for (const cell of path.slice(1).reverse()) {
        if (childLabels(cell).length) break;
        release(cell);
      }
      return true;
    },
    writeTerminal(source: string, range: number): boolean {
      if (!Number.isInteger(range) || range < 1 || range > 0xffffffff) {
        throw new RangeError('Expected an unsigned terminal range');
      }
      const key = sourceBytes(source);
      if (!key) return false;
      let parent = root;
      let inserted = false;
      for (let position = 0; position <= key.length; position++) {
        const label = key[position] ?? 0;
        let child = base(parent) + label;
        while (child >= size) grow();
        if (check(child) !== parent) {
          child = claimEdge(parent, label);
          inserted = true;
          if (position < key.length) {
            setBase(child, findBase(key[position + 1] ?? 0, []));
          }
        }
        parent = child;
      }
      setBase(parent, range);
      if (inserted) updateKeyCount(1);
      return true;
    },
  };
}
