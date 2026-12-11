import {
  accumulateSegment,
  assembleStatisticalBatches,
  type Candidate,
  completionWeight,
  incrementLearnedCount,
  normalizeMlScore,
  orderExactHistory,
  presentCandidates,
  replacesCompletionCutoff,
  reweightMlScore,
  selectMlBatch,
  sumMlPrefixWeights,
} from '@research/native/ranking-replay';
import { sortNativeMlBatch } from '@research/native/ranking-sort';
import { expect, test } from 'bun:test';

const candidate = (text: string, score: number, tag = 0): Candidate => ({
  text,
  score,
  tag,
});

test('retains input order for score ties in a short ML batch after binary32 rounding', () => {
  const rows = [
    candidate('z', 1),
    candidate('a', 1 + 2 ** -25),
    candidate('c', 2),
  ];
  expect(sortNativeMlBatch(rows).map(({ text }) => text)).toEqual([
    'c',
    'z',
    'a',
  ]);
  expect(
    sortNativeMlBatch(sortNativeMlBatch(rows)).map(({ text }) => text)
  ).toEqual(['c', 'z', 'a']);
});

test('permutes mixed ties at the 33-row partition boundary', () => {
  const rows = Array.from({ length: 33 }, (_, id) => ({
    id,
    score: id === 1 || id === 31 ? 2 : 1,
  }));
  expect(sortNativeMlBatch(rows.slice(0, 32)).map(({ id }) => id)).toEqual([
    1,
    31,
    0,
    ...Array.from({ length: 29 }, (_, index) => index + 2),
  ]);
  // The partition fills the left hole with row 31 and moves row 0 past the equal block.
  expect(sortNativeMlBatch(rows).map(({ id }) => id)).toEqual([
    1,
    31,
    ...Array.from({ length: 29 }, (_, index) => index + 2),
    0,
    32,
  ]);
  expect(
    sortNativeMlBatch(rows.map(({ id }) => ({ id, score: 1 }))).map(
      ({ id }) => id
    )
  ).toEqual(rows.map(({ id }) => id));
});

test('orders larger ML batches without losing candidates during partitioning', () => {
  const rows = Array.from({ length: 257 }, (_, id) => ({
    id,
    score: (id * 13) % 71,
  }));
  const sorted = sortNativeMlBatch(rows);
  expect(sorted.map(({ score }) => score)).toEqual(
    rows.map(({ score }) => score).sort((a, b) => b - a)
  );
  expect(new Set(sorted)).toEqual(new Set(rows));
});

test('rounds accumulated and normalized ML scores at binary32 stores', () => {
  const large = 2 ** 24;
  expect(accumulateSegment(large, 1, 1, 1)).toBe(large);
  expect(accumulateSegment(large, 1, 2, 1)).toBe(large + 2);
  expect(accumulateSegment(-1, 1 + 2 ** -23, 1 - 2 ** -23, 1)).toBe(
    -(2 ** -46)
  );
  expect(normalizeMlScore(1, new TextEncoder().encode('அ').length)).toBe(
    0.3333333432674408
  );
  expect(reweightMlScore(1, 16_777_217)).toBe(16_777_216);
  expect(reweightMlScore(2, 0x80000000)).toBe(2);
});

test('uses distinct integer rounding and tie rules in indexed word lookups', () => {
  expect(completionWeight(19, 3, true)).toBe(2);
  expect(completionWeight(-19, 3, true)).toBe(-2);
  expect(sumMlPrefixWeights([{ weight: -19, encodedByteGap: 33 }])).toBe(-10);
  expect(
    sumMlPrefixWeights([
      { weight: 0x7fffffff, encodedByteGap: 0 },
      { weight: 1, encodedByteGap: 0 },
    ])
  ).toBe(-0x80000000);
  const cutoff = { weight: 2, encodedKey: Uint8Array.of(0x7f) };
  expect(
    replacesCompletionCutoff(
      { weight: 2, encodedKey: Uint8Array.of(0x80) },
      cutoff
    )
  ).toBe(true);
  expect(replacesCompletionCutoff(cutoff, cutoff)).toBe(false);
  expect(
    replacesCompletionCutoff(
      { weight: 1, encodedKey: Uint8Array.of(0xff) },
      cutoff
    )
  ).toBe(false);
});

test('promotes the first Soundex match and stores its raised score without sorting again', () => {
  const high = 2 ** 24;
  const rows = [
    candidate('highest', high),
    candidate('soundex', 2),
    candidate('third', 1),
  ];
  expect(
    selectMlBatch(rows, 3, (row, check) => !check || row.text === 'soundex')
  ).toEqual([
    candidate('soundex', high),
    candidate('highest', high),
    candidate('third', 1),
  ]);
});

test('orders exact history by signed stored count and then target bytes', () => {
  const row = (target: string, count: number, isModified = true) => ({
    source: 'ka',
    target,
    count,
    isModified,
  });
  const records = [
    row('கு', 7),
    row('கா', 7),
    row('க', 7),
    row('கீ', 1, false),
    row('கூ', 6),
  ];
  expect(orderExactHistory('ka', records).map(({ text }) => text)).toEqual([
    'கீ',
    'க',
    'கா',
    'கு',
    'கூ',
  ]);
  records[4]!.count = incrementLearnedCount(7, 4)!;
  expect(orderExactHistory('ka', records)[1]).toEqual(candidate('கூ', 1, 4));
  expect(incrementLearnedCount(0x7fffffff, 0)).toBe(0x7fffffff);
  expect(incrementLearnedCount(7, 5)).toBeUndefined();
});

test('preserves earlier history provenance when a duplicate raises its score', () => {
  const batches = {
    exactHistory: [candidate('கொ', 1, 4)],
    lookup: [candidate('கொ', 200), candidate('கா', 100)],
    statistical: [candidate('கு', 3)],
    prefixHistory: [candidate('கூ', 1, 5)],
    completion: [candidate('கை', 10, 1)],
    limit: 4,
    completionCount: 1,
    historyEnabled: true,
    transform: (text: string) => (text === 'கொ' ? 'கொ' : text),
  };
  const ordered = assembleStatisticalBatches(batches);
  expect(ordered).toEqual([
    candidate('கொ', 201, 4),
    candidate('கா', 100),
    candidate('கு', 3),
    candidate('கூ', 1, 5),
  ]);
  expect(assembleStatisticalBatches({ ...batches, limit: 1 })).toEqual([
    candidate('கொ', 1, 4),
  ]);
  expect(
    assembleStatisticalBatches({ ...batches, historyEnabled: false }).map(
      ({ tag }) => tag
    )
  ).toEqual([0, 0, 0, 1]);
  expect(presentCandidates('ko', ordered, 2).map(({ tag }) => tag)).toEqual([
    4, 0, 0, 0, 5,
  ]);
  expect(presentCandidates('கொ', ordered, 2).map(({ tag }) => tag)).toEqual([
    4, 0, 0, 5,
  ]);
});

test('restores prefix history from the trimmed tail before built-in completions', () => {
  const ordered = assembleStatisticalBatches({
    statistical: [
      candidate('a', 4),
      candidate('b', 3),
      candidate('c', 2),
      candidate('d', 2),
    ],
    prefixHistory: [candidate('learned prefix', 1, 5)],
    completion: [
      candidate('word completion', 100, 1),
      candidate('other completion', 90, 1),
    ],
    limit: 4,
    completionCount: 2,
    historyEnabled: true,
  });
  expect(ordered.map(({ text, tag }) => [text, tag])).toEqual([
    ['a', 0],
    ['b', 0],
    ['learned prefix', 5],
    ['word completion', 1],
  ]);
});

test('keeps the raw leading custom rows and their completion slots', () => {
  const ordered = assembleStatisticalBatches({
    custom: [candidate('macro', 1, 2)],
    exactHistory: [candidate('learned', 1, 4)],
    statistical: [candidate('other', 1)],
    completion: [candidate('word', 9, 1), candidate('second word', 8, 1)],
    limit: 4,
    completionCount: 2,
    historyEnabled: true,
    transform: (text) => (text === 'macro' ? 'rewritten' : text),
  });
  expect(ordered.map(({ text }) => text)).toEqual([
    'macro',
    'learned',
    'other',
    'word',
  ]);
});
