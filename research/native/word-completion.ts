import { Buffer } from 'node:buffer';

import {
  type Candidate,
  completionWeight,
} from '@research/native/ranking-replay';

type WordRow = { encodedKey: Uint8Array; text: string; weight: number };
type WordPrefix = {
  encodedSeed: Uint8Array;
  rows: Iterable<WordRow>;
};

const maxScans = 20_000;
const seedMarker = 0x7fffffff;

/** Replays completion through the final insertion sort for at most 32 distinct targets. */
export function rankShortWordCompletions(
  candidates: readonly Pick<Candidate, 'text' | 'tag'>[],
  countPerSeed: number,
  lookup: (seed: string) => WordPrefix | undefined,
  penalize = true
): { text: string; weight: number }[] {
  if (!Number.isInteger(countPerSeed) || countPerSeed < 1) {
    throw new RangeError('Expected a positive completion count');
  }
  const bestByTarget = new Map<string, number>();
  const seeds = candidates.filter(({ tag }) => tag !== 2).slice(0, 2);
  for (const { text } of seeds) {
    bestByTarget.set(text, seedMarker);
    if (text.length === 0) continue;
    const result = lookup(text);
    if (!result) continue;

    const seedLength = Buffer.byteLength(text);
    let scanned = 0;
    const scored: WordRow[] = [];
    for (const row of result.rows) {
      const prefix = row.encodedKey.subarray(0, result.encodedSeed.length);
      if (Buffer.compare(prefix, result.encodedSeed) !== 0) break;
      if (row.encodedKey.length === result.encodedSeed.length) continue;
      if (scanned === maxScans) break;
      scanned++;
      scored.push({
        ...row,
        weight: completionWeight(
          row.weight,
          row.encodedKey.length - (seedLength + 4),
          penalize
        ),
      });
    }
    scored.sort(
      (left, right) =>
        right.weight - left.weight ||
        Buffer.compare(right.encodedKey, left.encodedKey)
    );
    for (const row of scored.slice(0, countPerSeed)) {
      const weight = Math.min(row.weight, seedMarker - 1);
      const previous = bestByTarget.get(row.text);
      if (previous === undefined || previous < weight)
        bestByTarget.set(row.text, weight);
    }
  }

  if (bestByTarget.size > 32) {
    throw new RangeError(
      'Completion replay covers at most 32 distinct targets including seeds'
    );
  }
  // After target-byte sorting and deduplication, the short signed-score sort is stable.
  return [...bestByTarget]
    .sort(
      ([left, aScore], [right, bScore]) =>
        bScore - aScore || Buffer.compare(Buffer.from(left), Buffer.from(right))
    )
    .filter(([, weight]) => weight !== seedMarker)
    .slice(0, countPerSeed)
    .map(([text, weight]) => ({ text, weight }));
}
