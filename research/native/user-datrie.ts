export interface UserDATrieComponent {
  integrity: bigint;
  header: Uint8Array;
  body: Uint8Array;
}

export interface UserDATrieComponents {
  records: UserDATrieComponent;
  index: UserDATrieComponent;
  trie: UserDATrieComponent;
}

export interface UserDATrieEntry {
  source: string;
  target: string;
  count: number;
  isModified: boolean;
}

const recordPrefixSize = 16;
const activeFlag = 0x80000000;
const valueMask = 0x7fffffff;
const cellSize = 8;
const symbolTableOffset = 0x14;
const symbolMapOffset = 0x114;
const rootCell = 1;
const firstIndexSlot = 2;
const keyLengthLimit = 64;
const alphabetLimit = 256;
const wildcard = 0x2a;
const rangeRadix = 0x1000;
const indexSlotLimit = 0xfffff;

const layout = {
  records: { tag: 'P-TABLE\0', headerSize: 16, countOffset: 8, itemSize: 1 },
  index: { tag: 'P-TABLE\0', headerSize: 8, countOffset: 4, itemSize: 4 },
  trie: {
    tag: 'DA-TRIE\0',
    headerSize: 0x218,
    countOffset: 12,
    itemSize: cellSize,
  },
} as const;

const componentOrder = ['records', 'index', 'trie'] as const;
type ComponentName = (typeof componentOrder)[number];

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function formatError(detail: string): Error {
  return new Error(`Invalid user DATrie: ${detail}`);
}

function bodyLength(name: ComponentName, header: Uint8Array): number {
  const format = layout[name];
  if (header.length !== format.headerSize) {
    throw formatError(`${name} header length`);
  }
  const fields = view(header);
  const count = fields.getUint32(format.countOffset, true);
  if (name === 'trie') {
    const alphabetSize = fields.getUint32(16, true);
    if (
      count < 256 ||
      count > 0x1fffffff ||
      alphabetSize < 1 ||
      alphabetSize > alphabetLimit
    ) {
      throw formatError('trie cell count or alphabet size');
    }
  }
  return count * format.itemSize;
}

/** Reads the three framed records. The envelope codec checks their integrity words. */
export function decodeUserDATrieComponents(
  bytes: Uint8Array,
  offset = 0
): { components: UserDATrieComponents; bytesRead: number } {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length) {
    throw formatError('component offset');
  }
  const fields = view(bytes);
  let position = offset;

  function read(name: ComponentName): UserDATrieComponent {
    const format = layout[name];
    const start = position + recordPrefixSize;
    const end = start + format.headerSize;
    if (end > bytes.length) {
      throw formatError(`truncated ${name} header`);
    }
    const tag = encoder.encode(format.tag);
    if (!tag.every((byte, index) => bytes[position + index] === byte)) {
      throw formatError(`${name} marker`);
    }
    const integrity = fields.getBigUint64(position + 8, true);
    const header = bytes.slice(start, end);
    position = end + bodyLength(name, header);
    if (position > bytes.length) {
      throw formatError(`truncated ${name} body`);
    }
    return { integrity, header, body: bytes.slice(end, position) };
  }

  const components = {
    records: read('records'),
    index: read('index'),
    trie: read('trie'),
  };
  return { components, bytesRead: position - offset };
}

export function encodeUserDATrieComponents(
  components: UserDATrieComponents
): Uint8Array {
  let size = 0;
  for (const name of componentOrder) {
    const { integrity, header, body } = components[name];
    if (
      integrity < 0n ||
      integrity > 0xffffffffffffffffn ||
      bodyLength(name, header) !== body.length
    ) {
      throw formatError(`${name} component extent or integrity word`);
    }
    size += recordPrefixSize + header.length + body.length;
  }

  const bytes = new Uint8Array(size);
  const fields = view(bytes);
  let position = 0;
  for (const name of componentOrder) {
    const { integrity, header, body } = components[name];
    bytes.set(encoder.encode(layout[name].tag), position);
    fields.setBigUint64(position + 8, integrity, true);
    position += recordPrefixSize;
    bytes.set(header, position);
    position += header.length;
    bytes.set(body, position);
    position += body.length;
  }
  return bytes;
}

function roundUp(value: number, multiple: number): number {
  return Math.ceil(value / multiple) * multiple;
}

function readRecords(
  component: UserDATrieComponent
): Map<number, UserDATrieEntry> {
  const { header, body } = component;
  const fields = view(header);
  const used = fields.getUint32(4, true);
  const count = fields.getUint32(12, true);
  if (used > body.length || count > Math.floor(used / 4)) {
    throw formatError('packed record bounds');
  }
  const packed = view(body);
  const records = new Map<number, UserDATrieEntry>();
  let offset = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 2 > used) {
      throw formatError('truncated packed record length');
    }
    const lengthAndFlag = packed.getUint16(offset, true);
    const length = lengthAndFlag >>> 2;
    const start = offset + 2;
    const next = offset + roundUp(length + 2, 4);
    if ((lengthAndFlag & 3) !== 1 || length < 8 || next > used) {
      throw formatError('packed record tag or size');
    }
    const sourceLength = packed.getUint8(start + 1);
    const targetLength = packed.getUint16(start + 2, true);
    if (
      sourceLength < 1 ||
      sourceLength > keyLengthLimit ||
      !targetLength ||
      8 + sourceLength + targetLength > length
    ) {
      throw formatError('entry string lengths');
    }
    const value = packed.getUint32(start + 4, true);
    const targetOffset = start + 8 + sourceLength;
    records.set(offset, {
      source: decoder.decode(body.subarray(start + 8, targetOffset)),
      target: decoder.decode(
        body.subarray(targetOffset, targetOffset + targetLength)
      ),
      count: value & valueMask,
      isModified: (value & activeFlag) !== 0,
    });
    offset = next;
  }
  return records;
}

function readIndex(component: UserDATrieComponent): Map<number, number> {
  const slots = component.body.length / 4;
  const values = view(component.body);
  if (
    slots < firstIndexSlot ||
    values.getUint32(0, true) >= activeFlag ||
    values.getUint32(4, true) >= activeFlag
  ) {
    throw formatError('reserved index slots');
  }

  const active = new Map<number, number>();
  for (let slot = firstIndexSlot; slot < slots; slot++) {
    const value = values.getUint32(slot * 4, true);
    if (value >= activeFlag) {
      active.set(slot, value & valueMask);
    }
  }
  return active;
}

function readTrie(component: UserDATrieComponent): Map<string, number> {
  const { header, body } = component;
  const cells = view(body);
  const cellCount = body.length / cellSize;
  const base = (cell: number) => cells.getInt32(cell * cellSize, true);
  const parent = (cell: number) => cells.getInt32(cell * cellSize + 4, true);
  const fields = view(header);
  const wildcardByte = fields.getUint32(4, true);
  const alphabetSize = fields.getUint32(16, true);

  if (
    base(0) > 0 ||
    parent(0) > 0 ||
    base(rootCell) <= 0 ||
    parent(rootCell) <= 0
  ) {
    throw formatError('trie reserved cells');
  }
  const freeCells = new Set<number>();
  let previous = 0;
  let current = -parent(0);
  while (current !== 0) {
    if (
      current < 2 ||
      current >= cellCount ||
      freeCells.has(current) ||
      base(current) !== -previous
    ) {
      throw formatError('trie free list');
    }
    freeCells.add(current);
    previous = current;
    current = -parent(current);
  }
  if (base(0) !== -previous) {
    throw formatError('trie free list tail');
  }

  const keys = new Map<string, number>();
  for (let cell = 2; cell < cellCount; cell++) {
    if (freeCells.has(cell)) {
      continue;
    }
    const ancestor = parent(cell);
    if (ancestor < 1 || ancestor >= cellCount || freeCells.has(ancestor)) {
      throw formatError('trie parent');
    }
    if (base(ancestor) !== cell) {
      continue;
    }

    const reversed: number[] = [];
    let child = ancestor;
    while (child !== rootCell) {
      const next = parent(child);
      if (
        next < 1 ||
        next >= cellCount ||
        freeCells.has(next) ||
        reversed.length >= keyLengthLimit
      ) {
        throw formatError('trie key ancestry');
      }
      const byte = child - base(next);
      if (byte < 1 || byte >= alphabetLimit) {
        throw formatError('trie transition byte');
      }
      const label = fields.getUint8(symbolMapOffset + byte);
      if (
        byte === wildcardByte ||
        label === 0 ||
        label >= alphabetSize ||
        fields.getUint8(symbolTableOffset + label) !== byte
      ) {
        throw formatError('trie transition byte');
      }
      reversed.push(byte);
      child = next;
    }
    if (!reversed.length) {
      throw formatError('trie terminal payload');
    }
    const key = decoder.decode(Uint8Array.from(reversed.reverse()));
    if (keys.has(key)) {
      throw formatError('duplicate trie key');
    }
    keys.set(key, base(cell) >>> 0);
  }
  if (keys.size !== fields.getUint32(8, true)) {
    throw formatError('trie terminal count');
  }
  return keys;
}

/** Reconstructs literal UTF-8 rows and verifies the active index and trie links. */
export function readUserDATrieEntries(
  components: UserDATrieComponents
): UserDATrieEntry[] {
  for (const name of componentOrder) {
    const { header, body } = components[name];
    if (bodyLength(name, header) !== body.length) {
      throw formatError(`${name} body size`);
    }
  }
  const records = readRecords(components.records);
  const slots = readIndex(components.index);
  const trie = readTrie(components.trie);
  const rows: UserDATrieEntry[] = [];
  let source: string | undefined;
  let rangeStart = 0;
  let rangeLength = 0;

  function closeRange() {
    if (source === undefined) {
      return;
    }
    if (trie.get(source) !== rangeValue(rangeStart, rangeLength)) {
      throw formatError('trie terminal index range');
    }
    trie.delete(source);
  }

  for (const [slot, offset] of slots) {
    const row = records.get(offset);
    if (!row) {
      throw formatError('index record offset');
    }
    if (source !== row.source || slot !== rangeStart + rangeLength) {
      closeRange();
      source = row.source;
      rangeStart = slot;
      rangeLength = 0;
    }
    rangeLength++;
    records.delete(offset);
    rows.push(row);
  }
  closeRange();
  if (records.size || trie.size) {
    throw formatError('unreferenced records or trie keys');
  }
  return rows;
}

function rangeValue(slot: number, count: number): number {
  if (slot > indexSlotLimit || count >= rangeRadix) {
    throw formatError('source range size');
  }
  return slot * rangeRadix + count;
}

const syntheticEntries: readonly UserDATrieEntry[] = [
  { source: 'tamil', target: 'தமிழ்', count: 7, isModified: true },
  { source: 'தமிழ்', target: 'tamil', count: 3, isModified: false },
];

function createSyntheticTrie(keys: readonly Uint8Array[]): UserDATrieComponent {
  const cellCount = 256;
  const header = new Uint8Array(layout.trie.headerSize);
  const fields = view(header);
  const symbols = [...new Set([0, ...keys.flatMap((key) => [...key])])].sort(
    (a, b) => a - b
  );
  fields.setUint32(4, wildcard, true);
  fields.setUint32(8, keys.length, true);
  fields.setUint32(12, cellCount, true);
  fields.setUint32(16, symbols.length, true);
  header.set(symbols, symbolTableOffset);
  symbols.forEach((byte, label) =>
    fields.setUint8(symbolMapOffset + byte, label)
  );

  const body = new Uint8Array(cellCount * cellSize);
  const cells = view(body);
  const occupied = new Set([0, rootCell]);
  cells.setInt32(rootCell * cellSize + 4, rootCell, true);
  function allocate(parent: number, labels: readonly number[]): number {
    let base = 2;
    while (labels.some((label) => occupied.has(base + label))) {
      base++;
    }
    if (labels.some((label) => base + label >= cellCount)) {
      throw formatError('synthetic trie capacity');
    }
    cells.setInt32(parent * cellSize, base, true);
    for (const label of labels) {
      const child = base + label;
      occupied.add(child);
      cells.setInt32(child * cellSize + 4, parent, true);
    }
    return base;
  }

  const firstLabels = keys.map((key) => key[0]!);
  const rootBase = allocate(rootCell, firstLabels);
  keys.forEach((path, index) => {
    let parent = rootBase + firstLabels[index]!;
    for (const label of path.slice(1)) {
      parent = allocate(parent, [label]) + label;
    }
    const terminal = allocate(parent, [0]);
    cells.setInt32(
      terminal * cellSize,
      rangeValue(firstIndexSlot + index, 1),
      true
    );
  });

  let previous = 0;
  for (let cell = 2; cell < cellCount; cell++) {
    if (!occupied.has(cell)) {
      cells.setInt32(cell * cellSize, -previous, true);
      cells.setInt32(previous * cellSize + 4, -cell, true);
      previous = cell;
    }
  }
  cells.setInt32(0, -previous, true);
  return { integrity: 0n, header, body };
}

/** Builds a fixed, independently authored two-row fixture. */
export function createSyntheticUserDATrie(): UserDATrieComponents {
  const keys = syntheticEntries.map(({ source }) => encoder.encode(source));
  const targets = syntheticEntries.map(({ target }) => encoder.encode(target));
  const chunks = syntheticEntries.map((row, index) => {
    const source = keys[index]!;
    const target = targets[index]!;
    const size = 8 + source.length + target.length;
    const chunk = new Uint8Array(roundUp(size + 2, 4));
    const fields = view(chunk);
    fields.setUint16(0, size * 4 + 1, true);
    fields.setUint8(3, source.length);
    fields.setUint16(4, target.length, true);
    fields.setUint32(6, row.count + (row.isModified ? activeFlag : 0), true);
    chunk.set(source, 10);
    chunk.set(target, 10 + source.length);
    return chunk;
  });

  const used = chunks.reduce((size, chunk) => size + chunk.length, 0);
  const recordHeader = new Uint8Array(layout.records.headerSize);
  const recordBody = new Uint8Array(roundUp(used, 8));
  view(recordHeader).setUint32(4, used, true);
  view(recordHeader).setUint32(8, recordBody.length, true);
  view(recordHeader).setUint32(12, chunks.length, true);

  const slots = firstIndexSlot + chunks.length;
  const indexHeader = new Uint8Array(layout.index.headerSize);
  const indexBody = new Uint8Array(slots * 4);
  view(indexHeader).setUint32(4, slots, true);
  let offset = 0;
  chunks.forEach((chunk, index) => {
    recordBody.set(chunk, offset);
    view(indexBody).setUint32(
      (firstIndexSlot + index) * 4,
      activeFlag + offset,
      true
    );
    offset += chunk.length;
  });

  return {
    records: { integrity: 0n, header: recordHeader, body: recordBody },
    index: { integrity: 0n, header: indexHeader, body: indexBody },
    trie: createSyntheticTrie(keys),
  };
}
