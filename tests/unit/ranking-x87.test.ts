import {
  accumulateSegment,
  type Candidate,
  reweightMlBatch,
  reweightMlScore,
  selectMlBatch,
} from '@research/native/ranking-replay';
import { sortNativeMlBatch } from '@research/native/ranking-sort';
import { expect, test } from 'bun:test';

// Each fixture uses a fixed power of two as its unit.
function roundSignificand(value: bigint, precision: number): bigint {
  const discard = value.toString(2).length - precision;
  if (discard <= 0) return value;
  const unit = 1n << BigInt(discard);
  const retained = value / unit;
  const remainder = value % unit;
  const halfway = unit / 2n;
  return (
    (retained +
      BigInt(
        remainder > halfway || (remainder === halfway && retained % 2n === 1n)
      )) *
    unit
  );
}

function fromBinary32Bits(bits: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, bits);
  return view.getFloat32(0);
}

const candidate = (text: string, score: number): Candidate => ({
  text,
  score,
  tag: 0,
});

test('can turn a native reweight comparison into a tie at 53-bit intermediate precision', () => {
  const weight = 1_619_001_343;
  const unit = 2 ** 23;
  const product = BigInt(unit + 1) * BigInt(weight);
  const scoreFor = (precision: number) =>
    Number(roundSignificand(roundSignificand(product, precision), 24)) / unit;
  expect(scoreFor(24)).toBe(1_619_001_472);
  expect(scoreFor(53)).toBe(1_619_001_600);
  expect(scoreFor(64)).toBe(1_619_001_472);
  expect(reweightMlScore(1 + 2 ** -23, weight)).toBe(scoreFor(53));
  const fixed = candidate('fixed', 1_619_001_600);
  const order = (score: number) =>
    sortNativeMlBatch([candidate('reweighted', score), fixed]).map(
      ({ text }) => text
    );
  expect(order(scoreFor(53))).toEqual(['reweighted', 'fixed']);
  expect(order(scoreFor(64))).toEqual(['fixed', 'reweighted']);
});

test('distinguishes intermediate precision when a segment sum falls just below a midpoint', () => {
  const unit = 2n ** 56n;
  const accumulator = 1 + 2 ** -23;
  const targetWeight = (1 + 2 ** -16) * 2 ** -24;
  const sourceWeight = 1 - 2 ** -16;
  // The exact product adds 2^-24 - 2^-56 to the stored accumulator.
  const sum = unit + (unit >> 23n) + (unit >> 24n) - 1n;
  const store = (precision: number) =>
    Number(roundSignificand(roundSignificand(sum, precision), 24)) /
    Number(unit);
  expect(store(53)).toBe(1 + 2 ** -22);
  expect(store(64)).toBe(accumulator);
  expect(accumulateSegment(accumulator, targetWeight, sourceWeight, 1)).toBe(
    store(53)
  );
});

test('checks the stored binary32 cutoff and stops on the first score below it', () => {
  const scores = [0x3a831270, 0x3a83126f, 0x3a83126e].map(fromBinary32Bits);
  const rows = scores.map((score, index) => candidate(String(index), score));
  const inspected: string[] = [];
  const ranked = reweightMlBatch(rows, ({ text }) => {
    inspected.push(text);
    return { text, weight: 2 };
  });
  expect(inspected).toEqual(['0', '1']);
  expect(ranked.map(({ score }) => score)).toEqual([
    scores[0]! * 2,
    scores[1]! * 2,
    scores[2]!,
  ]);
});

test('counts successful reweights toward the 20-update cap', () => {
  const rows = Array.from({ length: 25 }, (_, index) =>
    candidate(String(index), 1)
  );
  const ranked = reweightMlBatch(rows, ({ text }) => ({
    text: `matched ${text}`,
    weight: Number(text) < 3 ? -1 : 2,
  }));
  expect(ranked.filter(({ score }) => score === 2)).toHaveLength(20);
  expect(ranked[2]).toEqual(rows[2]!);
  expect(ranked[22]).toEqual(candidate('matched 22', 2));
  expect(ranked[23]).toEqual(rows[23]!);
});

test('retains Soundex promotion across a nearest-even midpoint', () => {
  const second = 2 ** 24;
  expect(second + 1).toBeGreaterThan(second);
  expect(Math.fround(second + 1)).toBe(second);
  const sorted = [
    candidate('score leader', second),
    candidate('Soundex match', 1),
  ];
  const selected = selectMlBatch(
    sorted,
    2,
    (row, check) => !check || row.text === 'Soundex match'
  );
  expect(selected).toEqual([
    candidate('Soundex match', second),
    candidate('score leader', second),
  ]);
});
