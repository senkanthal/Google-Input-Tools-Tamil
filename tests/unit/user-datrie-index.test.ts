import {
  deleteDATrieIndexRange,
  insertDATrieIndexRange,
} from '@research/native/user-datrie-index';
import { expect, test } from 'bun:test';

test('allocates at the start of the first fitting free span and splits it', () => {
  const original = [null, null, 8, null, null, 24, null, null, 32];
  const inserted = insertDATrieIndexRange(original, 40);
  expect(inserted).toEqual({
    slots: [null, null, 8, 40, null, 24, null, null, 32],
    range: { start: 3, count: 1 },
  });
  expect(insertDATrieIndexRange(inserted.slots, 48).range).toEqual({
    start: 4,
    count: 1,
  });
  expect(original[3]).toBeNull();
});

test('grows the source range in neighboring freed space before seeking another span', () => {
  const inserted = insertDATrieIndexRange(
    [null, null, null, null, null, 8, 16, 24],
    32,
    { start: 6, count: 2, position: 1 }
  );
  expect(inserted).toEqual({
    slots: [null, null, 16, 32, 24, 8, null, null],
    range: { start: 2, count: 3 },
  });
  const coalesced = insertDATrieIndexRange(
    [null, null, null, null, 8, null, 16, 24, 40],
    32,
    { start: 6, count: 2, position: 1 }
  );
  expect(coalesced).toEqual({
    slots: [null, null, null, null, 8, 16, 32, 24, 40],
    range: { start: 5, count: 3 },
  });
});

test('credits the free tail and only grows the logical extent in pairs of slots', () => {
  const first = insertDATrieIndexRange([null, null], 0);
  expect(first.slots).toEqual([null, null, 0, null]);
  expect(insertDATrieIndexRange(first.slots, 4)).toEqual({
    slots: [null, null, 0, 4],
    range: { start: 3, count: 1 },
  });
  const inserted = insertDATrieIndexRange([null, null, 0, 4, 8, null], 20, {
    start: 2,
    count: 2,
    position: 2,
  });
  expect(inserted).toEqual({
    slots: [null, null, null, null, 8, 0, 4, 20],
    range: { start: 5, count: 3 },
  });
});

test('releases the left slot only when its free run is larger and reuses the freed range', () => {
  const left = deleteDATrieIndexRange(
    [null, null, 0, null, null, 8, 16, 24, null, 32],
    { start: 5, count: 3 },
    1
  );
  expect(left).toEqual({
    slots: [null, null, 0, null, null, null, 8, 24, null, 32],
    range: { start: 6, count: 2 },
  });
  const equal = deleteDATrieIndexRange(
    [null, null, 0, null, 8, 16, 24, null, 32],
    { start: 4, count: 3 },
    1
  );
  expect(equal).toEqual({
    slots: [null, null, 0, null, 8, 24, null, null, 32],
    range: { start: 4, count: 2 },
  });
  const sourceDeletion = deleteDATrieIndexRange(equal.slots, equal.range!);
  expect(sourceDeletion.range).toBeUndefined();
  expect(insertDATrieIndexRange(sourceDeletion.slots, 40).range).toEqual({
    start: 3,
    count: 1,
  });
});
