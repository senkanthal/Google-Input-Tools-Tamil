import { compareBytes, utf8Encoder } from '@research/native/utf8-bytes';

export type Candidate = { text: string; score: number; tag: number };
export type HistoryRecord = {
  source: string;
  target: string;
  count: number;
  isModified: boolean;
};

const f32 = Math.fround;

// These fixtures model binary32 stores under round-to-nearest.
export function accumulateSegment(
  score: number,
  targetWeight: number,
  sourceWeight: number,
  lengthFactor: 1 | 1.5
): number {
  return f32(f32(score) + f32(targetWeight) * f32(sourceWeight) * lengthFactor);
}

export function normalizeMlScore(
  score: number,
  targetByteLength: number
): number {
  return f32(f32(score) / targetByteLength);
}

export function reweightMlScore(score: number, wordWeight: number): number {
  const signed = wordWeight | 0;
  return signed > 0 ? f32(f32(score) * signed) : f32(score);
}

/** Takes the first sort's output and applies the indexed-word pass before the second sort. */
export function reweightMlBatch<T extends Candidate>(
  sorted: readonly T[],
  lookup: (row: T) => { text: string; weight: number } | undefined
): T[] {
  let updates = 0;
  let scan = true;
  return sorted.map((row) => {
    if (!scan || updates === 20) return row;
    if (f32(row.score) < f32(0.001)) {
      scan = false;
      return row;
    }
    const match = lookup(row);
    if (!match || (match.weight | 0) <= 0) return row;
    updates++;
    return {
      ...row,
      text: match.text,
      score: reweightMlScore(row.score, match.weight),
    };
  });
}

export function sumMlPrefixWeights(
  rows: readonly { weight: number; encodedByteGap: number }[]
): number {
  let weight = 0;
  for (const row of rows.slice(0, 20_000)) {
    weight = (weight + (row.weight >> row.encodedByteGap)) | 0;
  }
  return weight;
}

export function completionWeight(
  weight: number,
  encodedByteGap: number,
  penalize: boolean
): number {
  const signed = weight | 0;
  if (!penalize || encodedByteGap <= 0) return signed;
  const square = Math.imul(encodedByteGap, encodedByteGap);
  const quotient = Math.trunc(signed / square);
  if (!Number.isFinite(quotient) || quotient > 0x7fffffff) {
    throw new RangeError('x86 signed division fault');
  }
  return quotient | 0;
}

export function replacesCompletionCutoff(
  incoming: { weight: number; encodedKey: Uint8Array },
  cutoff: { weight: number; encodedKey: Uint8Array }
): boolean {
  const difference = (incoming.weight | 0) - (cutoff.weight | 0);
  return difference === 0
    ? compareBytes(incoming.encodedKey, cutoff.encodedKey) > 0
    : difference > 0;
}

export function selectMlBatch<T extends Candidate>(
  sorted: readonly T[],
  limit: number,
  accepts: (candidate: T, checkSoundex: boolean) => boolean
): T[] {
  const residual = sorted.slice();
  const selected: T[] = [];
  const preferred = residual
    .slice(0, 10)
    .findIndex((row) => accepts(row, true));
  if (preferred >= 0) selected.push(residual.splice(preferred, 1)[0]!);
  for (const row of residual.slice(0, 30)) {
    if (selected.length >= limit) break;
    if (accepts(row, false)) selected.push(row);
  }
  const [first, second] = selected;
  if (first && second && f32(first.score) < f32(second.score)) {
    selected[0] = { ...first, score: f32(f32(second.score) + 1) };
  }
  return selected;
}

export function orderExactHistory(
  source: string,
  records: readonly HistoryRecord[]
): Candidate[] {
  const stored = ({ count, isModified }: HistoryRecord) =>
    (count & 0x7fffffff) | (isModified ? 0x80000000 : 0);
  return records
    .filter((entry) => entry.source === source)
    .sort(
      (left, right) =>
        stored(right) - stored(left) ||
        compareBytes(
          utf8Encoder.encode(left.target),
          utf8Encoder.encode(right.target)
        )
    )
    .map(({ target }) => ({ text: target, score: 1, tag: 4 }));
}

export function incrementLearnedCount(
  count: number,
  tag: number
): number | undefined {
  if (tag === 0 || tag === 4) return Math.min(0x7fffffff, count + 1);
}

/** Replays the common append merge on prepared ordinary statistical batches. */
export function assembleStatisticalBatches({
  custom = [],
  exactHistory = [],
  lookup = [],
  statistical = [],
  prefixHistory = [],
  completion,
  limit,
  completionCount,
  historyEnabled,
  transform = (text) => text,
}: {
  custom?: readonly Candidate[];
  exactHistory?: readonly Candidate[];
  lookup?: readonly Candidate[];
  statistical?: readonly Candidate[];
  prefixHistory?: readonly Candidate[];
  completion?: readonly Candidate[];
  limit: number;
  completionCount: number;
  historyEnabled: boolean;
  transform?: (text: string) => string;
}): Candidate[] {
  const result: Candidate[] = [];
  const seen = new Set<string>();
  function merge(batch: readonly Candidate[]) {
    const tail = result.at(-1);
    if (tail && batch.length) {
      const incoming = f32(batch[0]!.score);
      if (tail.score <= incoming) {
        for (const row of result) row.score = f32(row.score + incoming);
      }
    }
    for (const row of batch) {
      const text = transform(row.text);
      if (seen.has(text)) continue;
      seen.add(text);
      result.push({ ...row, text, score: f32(row.score) });
    }
  }

  for (const row of custom) {
    seen.add(row.text);
    result.push({ ...row, score: f32(row.score) });
  }
  if (result.length >= limit) return result.slice(0, limit);
  if (historyEnabled) merge(exactHistory);
  if (result.length >= limit) return result.slice(0, limit);
  merge(lookup.slice(0, limit));
  if (result.length >= limit) return result.slice(0, limit);
  merge(statistical);
  if (historyEnabled && completionCount > 0) merge(prefixHistory);
  if (completion && completionCount > 0 && completionCount < limit) {
    const firstOrdinary = result.findIndex(({ tag }) => tag !== 2);
    if (firstOrdinary !== -1 || result.length === 0) {
      const head = Math.min(
        result.length,
        Math.max(
          limit - completionCount + Math.max(firstOrdinary, 0),
          limit - completion.length
        )
      );
      const saved = result.splice(head).filter(({ tag }) => tag === 5);
      result.push(...saved.slice(0, limit - head));
      seen.clear();
      for (const row of result) seen.add(row.text);
      merge(completion.slice(0, limit - result.length));
    }
  }
  return result.slice(0, limit);
}

export function presentCandidates(
  literal: string,
  rows: readonly Candidate[],
  literalPosition: number
): { text: string; tag: number }[] {
  if (!literal) return [];
  const result = rows.map(({ text, tag }) => ({ text, tag }));
  if (rows.length === 0) return [{ text: literal, tag: 0 }];
  if (
    literalPosition > 0 &&
    literalPosition <= rows.length &&
    !result.some(({ text }) => text === literal)
  ) {
    result.splice(literalPosition - 1, 0, { text: literal, tag: 0 });
  }
  return result;
}
