import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  Assets,
  engineDll,
  languagePack,
  localReports,
  sha256,
} from '@scripts/assets';
import {
  decodeRecoveredModel,
  dictionaryHeader,
  type ModelName,
  recoverDescriptors,
} from '@senkanthal/google-model';

interface Segment {
  sourceSegment: string;
  segmentType: number;
  sourceSegmentProb?: number;
  sourceSegmentCount?: number;
  targetMappings: { segment: string; probability: number }[];
}

interface Alphabet {
  languageCode: string;
  character: { ch: string; characterClass: number }[];
  canonicalPatterns: unknown[];
  normalizationRules: unknown[];
  specialStaticMappings: unknown[];
  validators: unknown[];
}

interface Soundex {
  soundexClass: { soundLabel: string[] }[];
  ruleSet: {
    language: string;
    rule: { token: string; soundLabel: string }[];
  }[];
}

interface Lookups {
  rule: { source: string; target: string }[];
}

const assets = new Assets();
const dll = await assets.read(engineDll);
const descriptors = recoverDescriptors(dll).map(({ descriptor }) => descriptor);
const inputHashes: Record<string, string> = { [engineDll]: sha256(dll) };

async function loadModel<T>(name: ModelName): Promise<T> {
  const path = `${languagePack}/${name}.bin`;
  const bytes = await assets.read(path);
  inputHashes[path] = sha256(bytes);
  // Field names and types come from the recovered proto2 descriptors.
  return decodeRecoveredModel(name, bytes, descriptors) as unknown as T;
}

function group<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const value = key(item);
    const bucket = groups.get(value);
    if (bucket) bucket.push(item);
    else groups.set(value, [item]);
  }
  return groups;
}

function histogram<T, K extends string | number>(
  items: Iterable<T>,
  key: (item: T) => K
) {
  return Object.fromEntries(
    [...group(items, key)].map(([value, rows]) => [value, rows.length])
  );
}

function difference<T>(items: Set<T>, other: Set<T>): T[] {
  return [...items].filter((item) => !other.has(item));
}

function codePoints(items: Iterable<string>): Set<string> {
  return new Set([...items].flatMap((item) => [...item]));
}

const [segments, source, target, soundex, lookups, dictionary] =
  await Promise.all([
    loadModel<{ segmentMappings: Segment[] }>('segment_mappings'),
    loadModel<Alphabet>('source_alphabet'),
    loadModel<Alphabet>('target_alphabet'),
    loadModel<Soundex>('soundex_rules'),
    loadModel<Lookups>('lookups_dictionary'),
    assets.read(`${languagePack}/dictionary.raw`),
  ]);
inputHashes[`${languagePack}/dictionary.raw`] = sha256(dictionary);

const segmentsBySource = group(
  segments.segmentMappings,
  (row) => row.sourceSegment
);
const segmentsByType = group(
  segments.segmentMappings,
  (row) => row.segmentType
);
const seenSegmentTargets = new Set(
  segments.segmentMappings.flatMap((row) =>
    row.targetMappings.map(({ segment }) => segment)
  )
);
const sharedSources = [...segmentsBySource.values()].filter(
  (rows) => rows.length > 1
);

function sameCandidateList(rows: Segment[], includeWeights: boolean) {
  const signatures = rows.map((row) =>
    JSON.stringify(
      row.targetMappings.map((item) =>
        includeWeights ? [item.segment, item.probability] : item.segment
      )
    )
  );
  return new Set(signatures).size === 1;
}

const epsilon = 0.00001;
function candidateTotal(row: Segment) {
  if (!row.targetMappings.length) return 'no-candidates';
  const total = row.targetMappings.reduce(
    (sum, item) => sum + item.probability,
    0
  );
  if (total < 1 - epsilon) return 'below-one';
  if (total > 1 + epsilon) return 'above-one';
  return 'near-one';
}

const segmentTypeProfiles = [...segmentsByType].map(([type, rows]) => {
  const probabilities = rows.flatMap((row) =>
    row.targetMappings.map((item) => item.probability)
  );
  const sourceWeights = rows.flatMap((row) =>
    Object.hasOwn(row, 'sourceSegmentProb') ? (row.sourceSegmentProb ?? []) : []
  );
  const minMax = (values: number[]) =>
    values.reduce<[number, number]>(
      ([min, max], value) => [Math.min(min, value), Math.max(max, value)],
      [Infinity, -Infinity]
    );
  return {
    type,
    records: rows.length,
    distinctSources: new Set(rows.map((row) => row.sourceSegment)).size,
    sourceLengths: histogram(rows, (row) => [...row.sourceSegment].length),
    sourceWeightMissing: rows.length - sourceWeights.length,
    sourceCountPresent: rows.filter((row) =>
      Object.hasOwn(row, 'sourceSegmentCount')
    ).length,
    sourceWeightRange: minMax(sourceWeights),
    sourceWeightAboveOne: sourceWeights.filter((weight) => weight > 1).length,
    sourceWeightInteger: sourceWeights.filter(Number.isInteger).length,
    candidateCounts: histogram(rows, (row) => row.targetMappings.length),
    candidateTotals: histogram(rows, candidateTotal),
    belowOneByCandidateCount: histogram(
      rows.filter((row) => candidateTotal(row) === 'below-one'),
      (row) => row.targetMappings.length
    ),
    targetProbabilityRange: minMax(probabilities),
    candidateWeightsAscending: rows.filter((row) =>
      row.targetMappings.some(
        ({ probability }, index) =>
          probability > (row.targetMappings[index - 1]?.probability ?? Infinity)
      )
    ).length,
    repeatedTargets: rows.filter(
      (row) =>
        row.targetMappings.length !==
        new Set(row.targetMappings.map((item) => item.segment)).size
    ).length,
    repeatedNfcTargets: rows.filter(
      (row) =>
        row.targetMappings.length !==
        new Set(row.targetMappings.map((item) => item.segment.normalize('NFC')))
          .size
    ).length,
  };
});

function alphabetCoverage(
  alphabet: Alphabet,
  corpora: Record<string, string[]>
) {
  const entries = new Set(alphabet.character.map((row) => row.ch));
  const declaredCodePoints = codePoints(entries);
  return {
    languageCode: alphabet.languageCode,
    records: alphabet.character.length,
    distinctEntries: entries.size,
    entryLengths: histogram(entries, (entry) => [...entry].length),
    classes: histogram(alphabet.character, (row) => row.characterClass),
    canonicalPatterns: alphabet.canonicalPatterns.length,
    normalizationRules: alphabet.normalizationRules.length,
    specialStaticMappings: alphabet.specialStaticMappings.length,
    validators: alphabet.validators.length,
    corpora: Object.fromEntries(
      Object.entries(corpora).map(([model, rows]) => {
        const unique = new Set(rows);
        const observedCodePoints = codePoints(unique);
        const checkCoverage = (form: 'NFC' | 'NFD') => {
          const normalize = (value: string) => value.normalize(form);
          return difference(
            codePoints([...unique].map(normalize)),
            codePoints([...entries].map(normalize))
          );
        };
        return [
          model,
          {
            records: rows.length,
            distinctStrings: unique.size,
            distinctNfcStrings: new Set(rows.map((row) => row.normalize('NFC')))
              .size,
            observedCodePoints: observedCodePoints.size,
            recordsOutsideDeclaredCodePoints: rows.filter((row) =>
              [...row].some((ch) => !declaredCodePoints.has(ch))
            ).length,
            codePointsOutsideAlphabet: difference(
              observedCodePoints,
              declaredCodePoints
            ),
            alphabetCodePointsUnobserved: difference(
              declaredCodePoints,
              observedCodePoints
            ),
            codePointsOutsideAlphabetAfterNfc: checkCoverage('NFC'),
            codePointsOutsideAlphabetAfterNfd: checkCoverage('NFD'),
            distinctStringsChangedByNfc: [...unique].filter(
              (row) => row !== row.normalize('NFC')
            ).length,
          },
        ];
      })
    ),
  };
}

const soundClassGroups = group(
  soundex.soundexClass.flatMap(({ soundLabel }) => soundLabel),
  (label) => label
);
const soundClassPairsSharingLabels = soundex.soundexClass.reduce(
  (pairs, { soundLabel }, index) =>
    pairs +
    soundex.soundexClass
      .slice(index + 1)
      .filter((other) =>
        soundLabel.some((label) => other.soundLabel.includes(label))
      ).length,
  0
);
const sourceLanguage = soundex.ruleSet.find(
  ({ language }) => language === source.languageCode
);
const targetLanguage = soundex.ruleSet.find(
  ({ language }) => language === target.languageCode
);
if (!sourceLanguage || !targetLanguage)
  throw new Error('Soundex rule sets lack matching alphabet language codes');

const sourceLabels = new Set(sourceLanguage.rule.map((row) => row.soundLabel));
const targetLabels = new Set(targetLanguage.rule.map((row) => row.soundLabel));
const allRuleLabels = new Set([...sourceLabels, ...targetLabels]);
const soundexProfiles = soundex.ruleSet.map(({ language, rule }) => {
  const byToken = group(rule, (row) => row.token);
  const labels = new Set(rule.map((row) => row.soundLabel));
  const segmentValues =
    language === source.languageCode ? segmentsBySource : seenSegmentTargets;
  return {
    language,
    records: rule.length,
    tokenLengths: histogram(rule, (row) => [...row.token].length),
    distinctTokens: byToken.size,
    distinctLabels: labels.size,
    labelsOutsideClasses: difference(labels, new Set(soundClassGroups.keys())),
    conflictingTokens: [...byToken].filter(
      ([, rows]) => new Set(rows.map((row) => row.soundLabel)).size > 1
    ),
    exactTokenOverlapWithSegments: [...byToken.keys()].filter((token) =>
      segmentValues.has(token)
    ).length,
    emptyTokens: rule.filter((row) => row.token === '').length,
    emptyLabels: rule.filter((row) => row.soundLabel === '').length,
  };
});

const report = {
  inputHashes: Object.fromEntries(
    Object.entries(inputHashes).sort(([a], [b]) => a.localeCompare(b))
  ),
  segments: {
    nearOneTolerance: epsilon,
    types: segmentTypeProfiles,
    distinctSources: segmentsBySource.size,
    distinctTargets: seenSegmentTargets.size,
    sourcesByNumberOfTypes: histogram(
      segmentsBySource.values(),
      (rows) => new Set(rows.map((row) => row.segmentType)).size
    ),
    sharedSourceTypeCombinations: histogram(sharedSources, (rows) =>
      [...new Set(rows.map((row) => row.segmentType))].sort().join(',')
    ),
    sameOrderedTargetListForSharedSource: sharedSources.filter((rows) =>
      sameCandidateList(rows, false)
    ).length,
    sameOrderedWeightedListForSharedSource: sharedSources.filter((rows) =>
      sameCandidateList(rows, true)
    ).length,
    allEmptyListsForSharedSource: sharedSources.filter((rows) =>
      rows.every((row) => row.targetMappings.length === 0)
    ).length,
  },
  sourceAlphabet: alphabetCoverage(source, {
    segments: segments.segmentMappings.map((row) => row.sourceSegment),
    lookups: lookups.rule.map((row) => row.source),
    soundex: sourceLanguage.rule.map((row) => row.token),
  }),
  targetAlphabet: alphabetCoverage(target, {
    segments: segments.segmentMappings.flatMap((row) =>
      row.targetMappings.map((item) => item.segment)
    ),
    lookups: lookups.rule.map((row) => row.target),
    dictionary: dictionaryHeader(dictionary).alphabet,
    soundex: targetLanguage.rule.map((row) => row.token),
  }),
  soundex: {
    classes: soundex.soundexClass.length,
    classSizes: histogram(soundex.soundexClass, (row) => row.soundLabel.length),
    distinctClassLabels: soundClassGroups.size,
    classPairsSharingLabels: soundClassPairsSharingLabels,
    repeatedClassLabels: [...soundClassGroups]
      .filter(([, labels]) => labels.length > 1)
      .map(([label]) => label),
    classLabelsOutsideRules: difference(
      new Set(soundClassGroups.keys()),
      allRuleLabels
    ),
    labelsInBothRuleSets: [...sourceLabels].filter((label) =>
      targetLabels.has(label)
    ).length,
    sourceOnlyLabels: difference(sourceLabels, targetLabels),
    targetOnlyLabels: difference(targetLabels, sourceLabels),
    ruleSets: soundexProfiles,
  },
};

const directory = join(localReports, 'models');
await mkdir(directory, { recursive: true });
const path = join(directory, 'profile.json');
await Bun.write(path, JSON.stringify(report, null, 2) + '\n');
console.log(path);
