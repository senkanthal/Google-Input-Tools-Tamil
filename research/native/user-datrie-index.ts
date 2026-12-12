type Slot = number | null;
type Range = { start: number; count: number };

const firstSlot = 2;

function checkIndex(slots: readonly Slot[]) {
  if (slots.length < firstSlot || slots[0] !== null || slots[1] !== null) {
    throw new RangeError('DATrie index must reserve the first two slots');
  }
}

function checkRange(slots: readonly Slot[], { start, count }: Range) {
  checkIndex(slots);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(count) ||
    start < firstSlot ||
    count < 1 ||
    start + count > slots.length ||
    slots.slice(start, start + count).includes(null)
  ) {
    throw new RangeError('DATrie source range must refer to active slots');
  }
}

function freeRunStart(slots: readonly Slot[], end: number) {
  while (end > firstSlot && slots[end - 1] === null) end--;
  return end;
}

function freeRunEnd(slots: readonly Slot[], start: number) {
  while (slots[start] === null) start++;
  return start;
}

function firstFit(slots: Slot[], count: number) {
  let start = firstSlot;
  while (start < slots.length) {
    const end = freeRunEnd(slots, start);
    if (end - start >= count) return start;
    start = end + 1;
  }

  const tail = freeRunStart(slots, slots.length);
  const needed = count - (slots.length - tail);
  const oldLength = slots.length;
  slots.length += Math.ceil(needed / 2) * 2;
  slots.fill(null, oldLength);
  return tail;
}

/** Replays logical index placement. Active values are packed-record offsets. */
export function insertDATrieIndexRange(
  input: readonly Slot[],
  recordOffset: number,
  existing?: Range & { position: number }
): { slots: Slot[]; range: Range } {
  checkIndex(input);
  if (
    !Number.isInteger(recordOffset) ||
    recordOffset < 0 ||
    recordOffset > 0x7fffffff
  ) {
    throw new RangeError('Invalid DATrie packed-record offset');
  }
  const slots = input.slice();
  let values: Slot[] = [recordOffset];
  let start: number;
  if (existing) {
    checkRange(input, existing);
    const { start: oldStart, count, position } = existing;
    if (!Number.isInteger(position) || position < 0 || position > count) {
      throw new RangeError('Invalid DATrie insertion position');
    }
    const end = oldStart + count;
    values = input.slice(oldStart, end);
    values.splice(position, 0, recordOffset);
    slots.fill(null, oldStart, end);
    const mergedStart = freeRunStart(slots, oldStart);
    start =
      freeRunEnd(slots, end) - mergedStart >= values.length
        ? mergedStart
        : firstFit(slots, values.length);
  } else {
    start = firstFit(slots, values.length);
  }
  values.forEach((value, index) => {
    slots[start + index] = value;
  });
  return { slots, range: { start, count: values.length } };
}

/** Replays pair removal, or an entire source removal when no position is supplied. */
export function deleteDATrieIndexRange(
  input: readonly Slot[],
  { start, count }: Range,
  position?: number
): { slots: Slot[]; range: Range | undefined } {
  checkRange(input, { start, count });
  const slots = input.slice();
  const end = start + count;
  if (
    position !== undefined &&
    (!Number.isInteger(position) || position < 0 || position >= count)
  ) {
    throw new RangeError('Invalid DATrie removal position');
  }
  if (position === undefined || count === 1) {
    slots.fill(null, start, end);
    return { slots, range: undefined };
  }

  const left = start - freeRunStart(slots, start);
  const right = freeRunEnd(slots, end) - end;
  const removed = start + position;
  if (left > right) {
    slots.copyWithin(start + 1, start, removed);
    slots[start] = null;
    start++;
  } else {
    slots.copyWithin(removed, removed + 1, end);
    slots[end - 1] = null;
  }
  return { slots, range: { start, count: count - 1 } };
}
