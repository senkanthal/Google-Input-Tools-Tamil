import { compareBytes, utf8Encoder } from '@research/native/utf8-bytes';

type StoredScore = { text: string; score: number };
type BucketRow = StoredScore & { bytes: Uint8Array; hash: number };

/** Hashes the target bytes used by the native ML accumulator. */
export function nativeMlAccumulatorHash(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash, 0x01000193) ^ byte;
  return ((hash & 0x7fffffff) * 16807) % 0x7fffffff;
}

/** Replays list order from valid UTF-8 text and scores already computed by the caller. */
export function replayMlAccumulator(
  updates: Iterable<StoredScore>
): StoredScore[] {
  let bucketCount = 8;
  let buckets = new Map<number, BucketRow[]>();
  let size = 0;

  function insert(row: BucketRow): boolean {
    const number = row.hash & (bucketCount - 1);
    const bucket = buckets.get(number);
    if (!bucket) {
      buckets.set(number, [row]);
      return true;
    }

    let position = bucket.length;
    while (position > 0) {
      const previous = bucket[position - 1]!;
      const comparison = compareBytes(row.bytes, previous.bytes);
      if (comparison === 0) {
        previous.score = row.score;
        return false;
      }
      if (comparison > 0) break;
      position--;
    }
    bucket.splice(position, 0, row);
    return true;
  }

  for (const { text, score } of updates) {
    const bytes = utf8Encoder.encode(text);
    if (
      !insert({
        text,
        score: Math.fround(score),
        bytes,
        hash: nativeMlAccumulatorHash(bytes),
      })
    )
      continue;
    if (Math.fround(++size / bucketCount) <= 1) continue;

    const previous = buckets;
    bucketCount *= 8;
    buckets = new Map();
    for (const bucket of previous.values()) {
      for (const row of bucket) insert(row);
    }
  }
  return [...buckets.values()].flatMap((bucket) =>
    bucket.map(({ text, score }) => ({ text, score }))
  );
}
