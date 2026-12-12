import {
  type Candidate,
  completionWeight,
} from '@research/native/ranking-replay';
import { sortNativeCompletionBatch } from '@research/native/ranking-sort';
import { compareBytes, utf8Encoder } from '@research/native/utf8-bytes';

type WordRow = { encodedKey: Uint8Array; text: string; weight: number };
type WordPrefix = {
  encodedSeed: Uint8Array;
  rows: Iterable<WordRow>;
};

const maxScans = 20_000;
const seedMarker = 0x7fffffff;

/** Replays completion through the final signed-weight sort and combined cap. */
export function rankWordCompletions(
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
    const result = lookup(text);
    if (!result) continue;

    const seedLength = utf8Encoder.encode(text).length;
    let scanned = 0;
    const scored: WordRow[] = [];
    for (const row of result.rows) {
      const prefix = row.encodedKey.subarray(0, result.encodedSeed.length);
      if (compareBytes(prefix, result.encodedSeed) !== 0) break;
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
        compareBytes(right.encodedKey, left.encodedKey)
    );
    for (const row of scored.slice(0, countPerSeed)) {
      const weight = Math.min(row.weight, seedMarker - 1);
      const previous = bestByTarget.get(row.text);
      if (previous === undefined || previous < weight)
        bestByTarget.set(row.text, weight);
    }
  }

  // The native grouping sort leaves distinct targets in byte order before the score sort.
  const targets = [...bestByTarget]
    .map(([text, weight]) => ({
      text,
      weight,
      bytes: utf8Encoder.encode(text),
    }))
    .sort((left, right) => compareBytes(left.bytes, right.bytes));
  return sortNativeCompletionBatch(targets)
    .filter(({ weight }) => weight !== seedMarker)
    .slice(0, countPerSeed)
    .map(({ text, weight }) => ({ text, weight }));
}
