import { sortNativeCompletionBatch } from '@research/native/ranking-sort';
import { expect, test } from 'bun:test';

test('drains a completion heap with the native right-child tie order', () => {
  // Successive pivot samples make the full 144-row sort exhaust its budget
  // with a 34-row tail still pending. Other positions contain groups of ties.
  const pivotSamples = [
    0, 18, 36, 54, 72, 90, 107, 125, 143, 1, 19, 37, 56, 74, 91, 109, 126, 2,
    20, 38, 57, 79, 95, 111, 127, 3, 21, 39, 58, 83, 98, 113, 128, 4, 22, 40,
    59, 87, 101, 115, 129, 5, 23, 41, 60, 78, 104, 117, 130, 6, 24, 42, 61, 82,
    71, 119, 131, 7, 25, 43, 62, 99, 110, 121, 132, 8, 26, 44, 63, 103, 81, 123,
    133, 9, 27, 45, 64, 86, 116, 69, 134, 10, 28, 46, 65, 77, 93, 80, 135, 11,
    29, 47, 66, 85, 122, 88, 136, 12, 30, 48, 67, 114, 105, 96, 137, 13, 31, 49,
    68, 73, 84, 94, 138,
  ];
  const weights = new Map(pivotSamples.map((id, index) => [id, -1 - index]));
  const rows = Array.from({ length: 144 }, (_, id) => ({
    id,
    weight: weights.get(id) ?? -1000 - (id % 7),
  }));

  const sorted = sortNativeCompletionBatch(rows);
  expect(sorted.map(({ weight }) => weight)).toEqual(
    rows.map(({ weight }) => weight).sort((left, right) => right - left)
  );
  expect(new Set(sorted.map(({ id }) => id)).size).toBe(rows.length);
  expect(sorted.slice(-6).map(({ id }) => id)).toEqual([
    118, 76, 97, 55, 34, 139,
  ]);
});
