import { type MlFeedRow, replayMlFeed } from '@research/native/ml-feed';
import { type compileOfflineAlphabet } from '@research/native/offline-alphabet';
import { type OfflineWordDictionary } from '@research/native/offline-dictionary';
import { type compileOfflineSoundex } from '@research/native/offline-soundex';
import {
  assembleStatisticalBatches,
  type Candidate,
  normalizeMlScore,
  reweightMlBatch,
  selectMlBatch,
} from '@research/native/ranking-replay';
import { sortNativeMlBatch } from '@research/native/ranking-sort';
import { lookupEntries, segmentEntries } from '@senkanthal/google-model';

const segmentTypes = ['SIMPLE', 'PREFIX', 'SUFFIX'] as const;
const encoder = new TextEncoder();

export function validateOfflineMlToken(source: string) {
  if (!/^[a-z]{1,32}$/.test(source)) {
    throw new RangeError('Expected one lowercase ASCII token of 1–32 letters');
  }
}

export function decodeOfflineMlToken(
  source: string,
  model: {
    lookup: Uint8Array;
    segments: Uint8Array;
    sourceAlphabet: ReturnType<typeof compileOfflineAlphabet>;
    targetAlphabet: ReturnType<typeof compileOfflineAlphabet>;
    soundex: ReturnType<typeof compileOfflineSoundex>;
    dictionary: OfflineWordDictionary;
  },
  limit: number,
  completionCount = 0
) {
  validateOfflineMlToken(source);
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new RangeError('Expected an ML candidate limit between 1 and 20');
  }
  if (
    !Number.isInteger(completionCount) ||
    completionCount < 0 ||
    completionCount >= limit
  ) {
    throw new RangeError(
      'Expected a completion count smaller than the candidate limit'
    );
  }
  const { sourceAlphabet, targetAlphabet, soundex, dictionary } = model;

  const lookup: Candidate[] = [];
  for (const row of lookupEntries(model.lookup)) {
    if (row.source === source && lookup.length < limit) {
      lookup.push({ text: row.target, score: row.weight, tag: 0 });
    }
  }

  const merge = (statistical: Candidate[], completion?: Candidate[]) =>
    assembleStatisticalBatches({
      lookup,
      statistical,
      completion,
      limit,
      completionCount,
      historyEnabled: false,
      transform: targetAlphabet.canonicalize,
    });
  const result = (rows: Candidate[]) =>
    rows.map(({ text, score }) => ({ text, score }));

  const direct = merge([]);
  if (direct.length === limit) return result(direct);

  const rows: MlFeedRow[] = [];
  for (const segment of segmentEntries(model.segments)) {
    const { context, weight, offset } = segment;
    const type = context === undefined ? undefined : segmentTypes[context];
    if (type === undefined || weight === undefined) {
      throw new Error(`Expected a segment type and weight at offset ${offset}`);
    }
    if (!source.includes(segment.source)) continue;
    rows.push({
      type,
      source: segment.source,
      sourceScore: weight,
      targets: segment.candidates.map(({ target, probability }) => ({
        text: target,
        score: probability,
      })),
    });
  }

  const generated = replayMlFeed(source, {
    rows,
    suffixLimit: 50,
    contributionLimit: 100_000,
    vowelSuppressor: targetAlphabet.vowelSuppressor,
    allowsVowelSuppressor: ({
      leftSource,
      rightSource,
      leftTarget,
      rightTarget,
    }) =>
      sourceAlphabet.canJoinBoundary([...leftSource].at(-1) ?? '') &&
      sourceAlphabet.canJoinBoundary([...rightSource][0] ?? '') &&
      targetAlphabet.canJoinBoundary([...leftTarget].at(-1) ?? '') &&
      targetAlphabet.canJoinBoundary([...rightTarget][0] ?? ''),
  });
  const ranked = sortNativeMlBatch(
    generated.rows
      .filter(({ text }) => text.length > 0)
      .map(({ text, score }) => {
        const normalized = normalizeMlScore(score, encoder.encode(text).length);
        if (!Number.isFinite(normalized)) {
          throw new RangeError('ML feed produced a non-finite candidate score');
        }
        return { text, score: normalized, tag: 0 };
      })
  );
  const reweighted = sortNativeMlBatch(
    reweightMlBatch(ranked, ({ text }) => dictionary.reweight(text))
  );
  const soundexSource = sourceAlphabet.canonicalize(source);
  const statistical = selectMlBatch(
    reweighted,
    limit,
    ({ text }, checkSoundex) =>
      targetAlphabet.validate(text) &&
      (!checkSoundex ||
        [...soundexSource].length > 20 ||
        soundex.matches(
          sourceAlphabet.language,
          soundexSource,
          targetAlphabet.language,
          targetAlphabet.canonicalize(text)
        ))
  );
  const prepared = merge(statistical);
  if (!completionCount) return result(prepared);
  return result(
    merge(statistical, dictionary.complete(prepared, completionCount))
  );
}
