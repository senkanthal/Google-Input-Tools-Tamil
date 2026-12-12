import { Buffer } from 'node:buffer';

import {
  nativeMlAccumulatorHash,
  replayMlAccumulator,
} from '@research/native/ml-accumulator';
import { normalizeMlScore } from '@research/native/ranking-replay';
import { sortNativeMlBatch } from '@research/native/ranking-sort';
import { expect, test } from 'bun:test';

const keys = ['z', 'e', 'k', 'é', 's', 'c', 'a', 'b'];
const stored = (text: string) => ({ text, score: Buffer.byteLength(text) });

test('hashes length-delimited target bytes before masking to the bucket', () => {
  expect(nativeMlAccumulatorHash(Buffer.from('a'))).toBe(1858993608);
  expect(nativeMlAccumulatorHash(Buffer.from('க'))).toBe(18766633);
  expect(nativeMlAccumulatorHash(Uint8Array.of(0))).toBe(1857396943);
  expect(nativeMlAccumulatorHash(new Uint8Array())).toBe(2109337876);
});

test('keeps first-occupation bucket order, sorted collisions, and a duplicate in place', () => {
  const rows = replayMlAccumulator([
    ...keys.map(stored),
    { text: 'k', score: 9 },
  ]);
  expect(rows.map(({ text }) => text)).toEqual([
    'b',
    'z',
    'e',
    'c',
    'k',
    's',
    'é',
    'a',
  ]);
  expect(rows[4]).toEqual({ text: 'k', score: 9 });
});

test('the ninth key redistributes the old list before the stable short ML sort', () => {
  // All three start in bucket 2 in the eight-bucket table. The new table
  // visits "s" before "sm" and moves "é" next to "s" in bucket 10.
  const hashes = ['s', 'sm', 'é'].map((key) =>
    nativeMlAccumulatorHash(Buffer.from(key))
  );
  expect(hashes.map((hash) => hash & 7)).toEqual([2, 2, 2]);
  expect(hashes.map((hash) => hash & 63)).toEqual([10, 50, 10]);
  const rows = replayMlAccumulator([...keys, 'sm'].map(stored));
  const normalized = rows.map(({ text, score }) => ({
    text,
    score: normalizeMlScore(score, Buffer.byteLength(text)),
  }));
  expect(normalized.map(({ score }) => score)).toEqual(Array(9).fill(1));
  expect(rows.map(({ text }) => text)).toEqual([
    'b',
    'z',
    'e',
    'c',
    'k',
    's',
    'é',
    'sm',
    'a',
  ]);
  expect(sortNativeMlBatch(normalized)).toEqual(normalized);
});
