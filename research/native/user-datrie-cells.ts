import type { UserDATrieComponent } from '@research/native/user-datrie';

const root = 1;
const keyCountOffset = 8;
const forwardAlphabetOffset = 0x14;
const inverseAlphabetOffset = 0x114;
const encoder = new TextEncoder();

function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Cell mutation replay for valid authored components with no growth or relocation. */
export function replayDATrieCellUpdates(trie: UserDATrieComponent) {
  const header = dataView(trie.header);
  const cells = dataView(trie.body);
  const size = header.getUint32(12, true);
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

  function sourcePath(source: string): number[] {
    const key = encoder.encode(source);
    if (
      !key.length ||
      key.some((byte) => !trie.header[inverseAlphabetOffset + byte])
    )
      return [];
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

  return {
    deleteKey(source: string): boolean {
      const path = sourcePath(source);
      const parent = path.at(-1);
      if (parent === undefined) return false;
      const terminal = base(parent);
      if (terminal < 2 || terminal >= size || check(terminal) !== parent)
        return false;
      release(terminal);
      updateKeyCount(-1);
      for (const cell of path.slice(1).reverse()) {
        const start = base(cell);
        if (
          alphabet.some(
            (byte) => start + byte < size && check(start + byte) === cell
          )
        )
          break;
        release(cell);
      }
      return true;
    },
    writeTerminal(source: string, range: number): boolean {
      if (!Number.isInteger(range) || range < 1 || range > 0xffffffff) {
        throw new RangeError('Expected an unsigned terminal range');
      }
      const parent = sourcePath(source).at(-1);
      if (parent === undefined) return false;
      const terminal = base(parent);
      if (terminal < 2 || terminal >= size) return false;
      if (check(terminal) !== parent) {
        if (!isFree(terminal)) return false;
        const previous = -base(terminal);
        const next = -check(terminal);
        setCheck(previous, -next);
        setBase(next, -previous);
        setCheck(terminal, parent);
        updateKeyCount(1);
      }
      setBase(terminal, range);
      return true;
    },
  };
}
