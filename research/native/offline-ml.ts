import { type MlFeedRow, replayMlFeed } from '@research/native/ml-feed';
import { compileOfflineAlphabet } from '@research/native/offline-alphabet';
import { OfflineWordDictionary } from '@research/native/offline-dictionary';
import {
  readOfflineAlphabetModel,
  readOfflineSoundexModel,
} from '@research/native/offline-models';
import { compileOfflineSoundex } from '@research/native/offline-soundex';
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
const isToken = /^[a-z]{1,32}$/;
const romanSpans = /\p{Script=Latin}[\p{Script=Latin}\p{Mark}]*/gu;

export const offlineMlFiles = {
  'lookups_dictionary.bin': 16 * 1024 * 1024,
  'segment_mappings.bin': 16 * 1024 * 1024,
  'source_alphabet.bin': 1024 * 1024,
  'target_alphabet.bin': 1024 * 1024,
  'soundex_rules.bin': 1024 * 1024,
  'dictionary.raw': 64 * 1024 * 1024,
} as const;

export type OfflineMlFiles = Record<keyof typeof offlineMlFiles, Uint8Array>;

export async function readOfflineMlFiles(
  read: (name: keyof OfflineMlFiles, maxBytes: number) => Promise<Uint8Array>
): Promise<OfflineMlFiles> {
  const names = Object.keys(offlineMlFiles) as (keyof OfflineMlFiles)[];
  const entries = await Promise.all(
    names.map(
      async (name) => [name, await read(name, offlineMlFiles[name])] as const
    )
  );
  return Object.fromEntries(entries) as OfflineMlFiles;
}

export function validateOfflineMlToken(source: string) {
  if (!isToken.test(source)) {
    throw new RangeError('Expected one lowercase ASCII token of 1–32 letters');
  }
}

type OfflineMlCandidate = { text: string; score: number };

export function compileOfflineMlPack(files: OfflineMlFiles) {
  const sourceAlphabet = compileOfflineAlphabet(
    readOfflineAlphabetModel(files['source_alphabet.bin'])
  );
  const targetAlphabet = compileOfflineAlphabet(
    readOfflineAlphabetModel(files['target_alphabet.bin'])
  );
  const soundex = compileOfflineSoundex(
    readOfflineSoundexModel(files['soundex_rules.bin'])
  );
  const dictionary = new OfflineWordDictionary(
    files['dictionary.raw'],
    targetAlphabet.normalize
  );

  function group<T>(rows: Iterable<T>, key: (row: T) => string) {
    const index = new Map<string, T[]>();
    for (const row of rows) {
      const source = key(row);
      const existing = index.get(source);
      if (existing) existing.push(row);
      else index.set(source, [row]);
    }
    return index;
  }

  const lookup = group(
    lookupEntries(files['lookups_dictionary.bin']),
    (row) => row.source
  );
  function* readSegments(): Generator<MlFeedRow> {
    for (const segment of segmentEntries(files['segment_mappings.bin'])) {
      const { context, weight, offset } = segment;
      const type = context === undefined ? undefined : segmentTypes[context];
      if (type === undefined || weight === undefined) {
        throw new Error(
          `Expected a segment type and weight at offset ${offset}`
        );
      }
      yield {
        type,
        source: segment.source,
        sourceScore: weight,
        targets: segment.candidates.map(({ target, probability }) => ({
          text: target,
          score: probability,
        })),
      };
    }
  }
  const segments = group(readSegments(), (row) => row.source);
  return {
    lookup,
    segments,
    sourceAlphabet,
    targetAlphabet,
    soundex,
    dictionary,
  };
}

export function decodeOfflineMlToken(
  source: string,
  model: ReturnType<typeof compileOfflineMlPack>,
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

  const lookup = (model.lookup.get(source) ?? [])
    .slice(0, limit)
    .map(({ target, weight }) => ({ text: target, score: weight, tag: 0 }));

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
  const substrings = new Set<string>();
  for (let start = 0; start < source.length; start++) {
    for (let end = start + 1; end <= source.length; end++) {
      substrings.add(source.slice(start, end));
    }
  }
  for (const substring of substrings) {
    rows.push(...(model.segments.get(substring) ?? []));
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

/** Preserves literal spans. Phrases use the first candidate of each Roman token. */
export function decodeOfflineMlText(
  input: string,
  decode: (token: string) => readonly OfflineMlCandidate[]
): OfflineMlCandidate[] {
  if (!input) return [];
  const tokens = [...input.matchAll(romanSpans)].filter(([token]) =>
    isToken.test(token)
  );
  if (!tokens.length) return [{ text: input, score: 0 }];
  if (tokens.length === 1) {
    const { 0: token, index } = tokens[0]!;
    const candidates = decode(token);
    if (!candidates.length) return [{ text: input, score: 0 }];
    return candidates.map(({ text, score }) => ({
      text: input.slice(0, index) + text + input.slice(index + token.length),
      score,
    }));
  }
  const ranked = new Map<string, OfflineMlCandidate | undefined>();
  let score = 0;
  const text = input.replace(romanSpans, (token) => {
    if (!isToken.test(token)) return token;
    if (!ranked.has(token)) ranked.set(token, decode(token)[0]);
    const first = ranked.get(token);
    score += first?.score ?? 0;
    return first?.text ?? token;
  });
  return [{ text, score }];
}
