import { mkdir, stat } from 'node:fs/promises';
import { arch, cpus, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { compileOfflineAlphabet } from '@research/native/offline-alphabet';
import { OfflineWordDictionary } from '@research/native/offline-dictionary';
import { compileOfflineItrans } from '@research/native/offline-itrans';
import {
  decodeOfflineMlToken,
  validateOfflineMlToken,
} from '@research/native/offline-ml';
import {
  readOfflineAlphabetModel,
  readOfflineSoundexModel,
} from '@research/native/offline-models';
import { compileOfflineSoundex } from '@research/native/offline-soundex';
import {
  Assets,
  engineDll,
  languagePack,
  localReports,
  modelFiles,
  sha256,
} from '@scripts/assets';
import { asciiStrings, detectFormat, hex, wireTree } from '@senkanthal/binary';
import { type Strategy, TamilEngine } from '@senkanthal/engine';
import { evaluate } from '@senkanthal/engine/evaluate';
import { exampleModel, holdout } from '@senkanthal/engine/resources';
import {
  decodeRecoveredModel,
  descriptorReferences,
  dictionaryIndex,
  isModelName,
  lookupEntries,
  modelNames,
  recoverDescriptors,
  segmentEntries,
} from '@senkanthal/google-model';
import { IndexedDictionary } from '@senkanthal/google-model/dictionary';

const help = [
  'transliterate TEXT [--strategy weighted|rules|itrans] [--limit N] [--explain]',
  'compare TEXT | benchmark [--strategy STRATEGY] [--repeats N]',
  'resources example-model | resources holdout',
  'doctor | inventory | report',
  'hash PATH | inspect PATH [--offset N] [--limit N] | strings PATH [--match TEXT]',
  'protobuf inspect PATH [--depth N] | protobuf recover | native descriptors',
  'native ml TOKEN [--limit N] [--completions N] | native itrans TOKEN [--assets ROOT]',
  'model validate | model stats | model show NAME',
  'dictionary inspect | dictionary validate | dictionary lookup WORD | dictionary prefix PREFIX [--limit N] | dictionary entries [--offset N] [--limit N]',
  'Private paths are relative to TAMIL_ASSET_ROOT or --assets. Add --json for JSON output.',
];

const {
  positionals: [command, subcommand, ...rest],
  values,
} = parseArgs({
  allowPositionals: true,
  options: {
    assets: { type: 'string' },
    json: { type: 'boolean' },
    explain: { type: 'boolean' },
    strategy: { type: 'string' },
    limit: { type: 'string' },
    completions: { type: 'string' },
    offset: { type: 'string' },
    depth: { type: 'string' },
    match: { type: 'string' },
    repeats: { type: 'string' },
  },
});
const assets = new Assets(values.assets);
const strategies = ['weighted', 'rules', 'itrans'] as const;
const version = 'senkanthal-static-1';

function strategy(): Strategy {
  const selected = strategies.find(
    (item) => item === (values.strategy ?? 'weighted')
  );
  if (!selected) throw new Error('Choose weighted, rules, or itrans');
  return selected;
}

function integer(
  input: string | undefined,
  fallback: number,
  min: number,
  max: number
) {
  if (input === undefined) return fallback;
  if (!/^\d+$/.test(input) || Number(input) < min || Number(input) > max)
    throw new Error('Expected an integer between ' + min + ' and ' + max);
  return Number(input);
}

function required(value: string | undefined) {
  if (!value) throw new Error('Missing command argument');
  return value;
}

async function validation() {
  const dll = await assets.read(engineDll);
  const recovered = recoverDescriptors(dll);
  const schemas = recovered.map(({ descriptor }) => descriptor);
  const models = await Promise.all(
    modelNames.map(async (name) => {
      const bytes = await assets.read(languagePack + '/' + name + '.bin');
      const model = decodeRecoveredModel(name, bytes, schemas);
      return {
        name,
        bytes: bytes.length,
        sha256: sha256(bytes),
        type: model.$typeName,
        model,
      };
    })
  );
  return {
    experiment: version,
    dllSha256: sha256(dll),
    descriptors: recovered,
    models,
  };
}

async function stats() {
  const lookupBytes = await assets.read(
    languagePack + '/lookups_dictionary.bin'
  );
  const segmentBytes = await assets.read(
    languagePack + '/segment_mappings.bin'
  );
  const sourceKeys = new Set<string>();
  const sourceLengths: Record<number, number> = {};
  const targetLengths: Record<number, number> = {};
  const candidateCounts: Record<number, number> = {};
  const contextCounts: Record<string, number> = {};
  const lookupWeights: Record<string, number> = {};
  const increment = (
    histogram: Record<string, number>,
    key: string | number
  ) => {
    histogram[key] = (histogram[key] ?? 0) + 1;
  };
  let lookupCount = 0;
  const lookupExamples = [];
  for (const entry of lookupEntries(lookupBytes)) {
    lookupCount++;
    increment(lookupWeights, entry.weight);
    if (
      ['vanakkam', 'tamil', 'nanri', 'kaatru', 'pirahu'].includes(entry.source)
    )
      lookupExamples.push(entry);
  }
  let count = 0,
    duplicates = 0,
    nearOne = 0,
    emptyTargets = 0;
  let minCandidate = Infinity,
    maxCandidate = -Infinity,
    minSource = Infinity,
    maxSource = -Infinity;
  const ka = [];
  for (const segment of segmentEntries(segmentBytes)) {
    count++;
    if (sourceKeys.has(segment.source)) duplicates++;
    sourceKeys.add(segment.source);
    increment(sourceLengths, [...segment.source].length);
    increment(contextCounts, String(segment.context));
    increment(candidateCounts, segment.candidates.length);
    if (segment.source === 'ka') ka.push(segment);
    if (segment.weight !== undefined) {
      minSource = Math.min(minSource, segment.weight);
      maxSource = Math.max(maxSource, segment.weight);
    }
    let total = 0;
    for (const { target, probability } of segment.candidates) {
      increment(targetLengths, [...target].length);
      if (!target) emptyTargets++;
      total += probability;
      minCandidate = Math.min(minCandidate, probability);
      maxCandidate = Math.max(maxCandidate, probability);
    }
    if (Math.abs(total - 1) < 1e-5) nearOne++;
  }
  return {
    lookupCount,
    lookupWeights,
    lookupExamples,
    count,
    duplicates,
    nearOne,
    emptyTargets,
    sourceLengths,
    targetLengths,
    contextCounts,
    candidateCounts,
    candidateRange: [minCandidate, maxCandidate],
    sourceRange: [minSource, maxSource],
    ka,
  };
}

const json = (data: unknown) =>
  JSON.stringify(
    data,
    (_, item: unknown) => (typeof item === 'bigint' ? item.toString() : item),
    2
  );
const list = () => help.join('\n');

async function run(): Promise<unknown> {
  switch (command) {
    case undefined:
    case 'help':
      return list();
    case 'transliterate':
    case 'compare': {
      const input = [required(subcommand), ...rest].join(' ');
      const options = {
        explain: values.explain,
        limit: integer(values.limit, 5, 1, 20),
        reproducible: true,
      };
      const engine = new TamilEngine();
      if (command === 'compare')
        return strategies.map((choice) => {
          const start = performance.now();
          const candidates = engine.transliterate(input, {
            ...options,
            strategy: choice,
          });
          return {
            strategy: choice,
            ms: performance.now() - start,
            candidates,
          };
        });
      const ranked = engine.transliterate(input, {
        ...options,
        strategy: strategy(),
      });
      return values.json || values.explain
        ? ranked
        : ranked
            .map(({ text, score }) => text + '\t' + score.toFixed(3))
            .join('\n');
    }
    case 'resources':
      if (subcommand === 'example-model') return exampleModel;
      if (subcommand === 'holdout') return holdout;
      break;
    case 'benchmark': {
      const sources = {
        engine: '@senkanthal/engine',
        evaluation: '@senkanthal/engine/evaluate',
        corpus: '@senkanthal/engine/resources/holdout',
        rules: '@senkanthal/engine/resources/rules',
        lexicon: '@senkanthal/engine/resources/lexicon',
      };
      const hashes = await Promise.all(
        Object.entries(sources).map(async ([name, specifier]) => {
          const file = Bun.file(new URL(import.meta.resolve(specifier)));
          return [name, sha256(new Uint8Array(await file.arrayBuffer()))];
        })
      );
      return {
        ...evaluate(strategy(), integer(values.repeats, 10, 1, 100)),
        sourceSha256: Object.fromEntries(hashes),
        environment: {
          bun: Bun.version,
          platform: platform(),
          arch: arch(),
          cpu: cpus()[0]?.model,
          systemMemoryBytes: totalmem(),
          rssHighWaterBytes: process.resourceUsage().maxRSS * 1024,
        },
      };
    }
    case 'doctor': {
      const files = await Promise.all(
        [...modelFiles, engineDll].map(async (path) => {
          try {
            return { path, sha256: sha256(await assets.read(path)) };
          } catch (error) {
            return { path, error: String(error) };
          }
        })
      );
      const ghidraHome = process.env.GHIDRA_HOME;
      const ghidraHeadless = ghidraHome
        ? join(
            ghidraHome,
            'support',
            process.platform === 'win32'
              ? 'analyzeHeadless.bat'
              : 'analyzeHeadless'
          )
        : undefined;
      return {
        bun: Bun.version,
        typescript: import.meta.resolve('typescript'),
        assetRoot: assets.base,
        files,
        ghidraHome,
        ghidraHeadless: ghidraHeadless
          ? ((await stat(ghidraHeadless).catch(() => undefined))?.isFile() ??
            false)
          : false,
        java: Bun.which('java'),
        objdump: Bun.which('llvm-objdump') ?? Bun.which('objdump'),
      };
    }
    case 'inventory':
      return assets.inventory();
    case 'hash':
      return sha256(await assets.read(required(subcommand)));
    case 'inspect':
    case 'strings': {
      const bytes = await assets.read(required(subcommand));
      const limit = integer(values.limit, 128, 1, 4096);
      if (command === 'strings') {
        const hits = [];
        for (const match of asciiStrings(bytes)) {
          if (!match.text.includes(values.match ?? '')) continue;
          hits.push(match);
          if (hits.length >= limit) break;
        }
        return hits;
      }
      const offset = integer(values.offset, 0, 0, bytes.length);
      return {
        ...detectFormat(bytes),
        offset,
        bytes: bytes.length,
        sha256: sha256(bytes),
        hex: hex(bytes.subarray(offset, offset + limit)),
      };
    }
    case 'protobuf':
      if (subcommand === 'inspect')
        return wireTree(
          await assets.read(required(rest[0]), 262144),
          integer(values.depth, 1, 0, 4)
        );
      if (subcommand === 'recover') {
        const dll = await assets.read(engineDll);
        return { sha256: sha256(dll), descriptors: recoverDescriptors(dll) };
      }
      break;
    case 'native':
      if (subcommand === 'ml') {
        const source = rest.join(' ');
        validateOfflineMlToken(source);
        const limit = integer(values.limit, 5, 1, 20);
        const completions = integer(values.completions, 0, 0, limit - 1);
        const [
          lookup,
          segments,
          sourceAlphabetBytes,
          targetAlphabetBytes,
          soundexBytes,
          dictionaryBytes,
        ] = await Promise.all([
          assets.read(languagePack + '/lookups_dictionary.bin'),
          assets.read(languagePack + '/segment_mappings.bin'),
          assets.read(languagePack + '/source_alphabet.bin', 1024 * 1024),
          assets.read(languagePack + '/target_alphabet.bin', 1024 * 1024),
          assets.read(languagePack + '/soundex_rules.bin', 1024 * 1024),
          assets.read(languagePack + '/dictionary.raw'),
        ]);
        const targetAlphabet = compileOfflineAlphabet(
          readOfflineAlphabetModel(targetAlphabetBytes)
        );
        return decodeOfflineMlToken(
          source,
          {
            lookup,
            segments,
            sourceAlphabet: compileOfflineAlphabet(
              readOfflineAlphabetModel(sourceAlphabetBytes)
            ),
            targetAlphabet,
            soundex: compileOfflineSoundex(
              readOfflineSoundexModel(soundexBytes)
            ),
            dictionary: new OfflineWordDictionary(
              dictionaryBytes,
              targetAlphabet.normalize
            ),
          },
          limit,
          completions
        );
      }
      if (subcommand === 'itrans') {
        const source = rest.join(' ');
        if (
          !source ||
          /[\s\u0000]/u.test(source) ||
          Buffer.byteLength(source) > 256
        ) {
          throw new RangeError(
            'Expected one ITRANS token of up to 256 UTF-8 bytes'
          );
        }
        const [schemeBytes, targetAlphabetBytes] = await Promise.all([
          assets.read(languagePack + '/schemes/ITRANS_ta.scm', 1024 * 1024),
          assets.read(languagePack + '/target_alphabet.bin', 1024 * 1024),
        ]);
        const scheme = compileOfflineItrans(schemeBytes);
        const alphabet = compileOfflineAlphabet(
          readOfflineAlphabetModel(targetAlphabetBytes)
        );
        return {
          scheme: scheme.name,
          text: alphabet.canonicalize(scheme.transliterate(source)),
        };
      }
      if (subcommand === 'descriptors') {
        const dll = await assets.read(engineDll);
        return {
          experiment: version,
          sha256: sha256(dll),
          references: descriptorReferences(dll),
        };
      }
      break;
    case 'model':
      if (subcommand === 'validate') {
        const { models, ...source } = await validation();
        return {
          experiment: source.experiment,
          dllSha256: source.dllSha256,
          descriptorCount: source.descriptors.length,
          models: models.map(({ model, ...meta }) => ({
            ...meta,
            presentFields: Object.keys(model).filter(
              (name) => !name.startsWith('$')
            ),
          })),
        };
      }
      if (subcommand === 'stats') return stats();
      if (subcommand === 'show' && rest[0] && isModelName(rest[0])) {
        const name = rest[0];
        const bytes = await assets.read(languagePack + '/' + name + '.bin');
        return decodeRecoveredModel(
          name,
          bytes,
          recoverDescriptors(await assets.read(engineDll)).map(
            ({ descriptor }) => descriptor
          )
        );
      }
      break;
    case 'dictionary':
      if (
        subcommand &&
        ['inspect', 'validate', 'lookup', 'prefix', 'entries'].includes(
          subcommand
        )
      ) {
        const bytes = await assets.read(languagePack + '/dictionary.raw');
        if (subcommand === 'inspect')
          return {
            bytes: bytes.length,
            sha256: sha256(bytes),
            ...dictionaryIndex(bytes),
          };
        const dictionary = new IndexedDictionary(bytes);
        if (subcommand === 'validate')
          return { sha256: sha256(bytes), ...dictionary.validate() };
        if (subcommand === 'lookup')
          return dictionary.lookup(required(rest[0]));
        const limit = integer(values.limit, 20, 1, 100);
        if (subcommand === 'prefix')
          return dictionary.prefix(required(rest[0]), limit);
        return dictionary.entries(
          integer(values.offset, 0, 0, dictionary.size),
          limit
        );
      }
      break;
    case 'report': {
      const dictionary = await assets.read(languagePack + '/dictionary.raw');
      const data = {
        experiment: version,
        assets: await assets.inventory(),
        validation: await validation(),
        statistics: await stats(),
        dictionary: {
          index: dictionaryIndex(dictionary),
          validation: new IndexedDictionary(dictionary).validate(),
        },
        nativeReferences: descriptorReferences(await assets.read(engineDll)),
      };
      await mkdir(localReports, { recursive: true });
      const path = join(localReports, 'asset-report.json');
      await Bun.write(path, json(data));
      return { experiment: version, path, assetCount: data.assets.length };
    }
  }
  throw new Error('Unknown command. Run bun run cli help');
}

try {
  const result = await run();
  process.stdout.write(
    (typeof result === 'string' && !values.json ? result : json(result)) + '\n'
  );
} catch (error) {
  process.stderr.write(
    (error instanceof Error ? error.message : String(error)) + '\n'
  );
  process.exitCode = 1;
}
