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
  recoverDescriptors,
} from '@senkanthal/google-model';

interface SoundexModel {
  soundexClass: { soundLabel: string[] }[];
  ruleSet: {
    language: string;
    rule: { token: string; soundLabel: string }[];
  }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSoundexRule(value: unknown) {
  return (
    isRecord(value) &&
    typeof value.token === 'string' &&
    typeof value.soundLabel === 'string'
  );
}

function isSoundexModel(value: unknown): value is SoundexModel {
  return (
    isRecord(value) &&
    Array.isArray(value.soundexClass) &&
    value.soundexClass.every(
      (row: unknown) =>
        isRecord(row) &&
        Array.isArray(row.soundLabel) &&
        row.soundLabel.every((label: unknown) => typeof label === 'string')
    ) &&
    Array.isArray(value.ruleSet) &&
    value.ruleSet.every(
      (row: unknown) =>
        isRecord(row) &&
        typeof row.language === 'string' &&
        Array.isArray(row.rule) &&
        row.rule.every(isSoundexRule)
    )
  );
}

// This probe starts at the Soundexer boundary, after alphabet transformation.
const modelPath = `${languagePack}/soundex_rules.bin`;
const assets = new Assets();
const [dll, bytes] = await Promise.all([
  assets.read(engineDll),
  assets.read(modelPath),
]);
const descriptors = recoverDescriptors(dll).map(({ descriptor }) => descriptor);
const model = decodeRecoveredModel('soundex_rules', bytes, descriptors);
if (!isSoundexModel(model)) throw new Error('Unexpected Soundex model shape');
const classes = new Map<string, bigint>();
model.soundexClass.forEach(({ soundLabel }, index) => {
  const bit = BigInt.asUintN(64, 1n << BigInt(index));
  for (const label of soundLabel)
    classes.set(label, (classes.get(label) ?? 0n) | bit);
});

const mask = (label: string) => classes.get(label) ?? 0n;
const intersects = (left: bigint, right: bigint) => (left & right) !== 0n;
const vowel = mask('.v');
const silent = mask('.z');
const trailing = mask('.vie');

function compareMasks(left: bigint[], right: bigint[]) {
  for (const [index, a] of left.entries()) {
    const b = right[index];
    if (b === undefined) return 1;
    if (a !== b) return a < b ? -1 : 1;
  }
  return left.length - right.length;
}

const tables = new Map<string, Map<string, bigint[][]>>();
for (const { language, rule } of model.ruleSet) {
  if (tables.has(language))
    throw new Error(`Unexpected duplicate language ${language}`);
  const table = new Map<string, bigint[][]>();
  for (const { token, soundLabel } of rule) {
    if (!token || !soundLabel) continue;
    if (!/^[\x00-\x7F]*$/.test(soundLabel))
      throw new Error('Expected ASCII sound labels');
    const sequence = (soundLabel.match(/\.[\s\S]?|[a-zA-Z]/g) ?? []).flatMap(
      (label) => {
        const unit = classes.get(label);
        return unit !== undefined && !intersects(unit, silent) ? [unit] : [];
      }
    );
    const keys = /^[\^~$]/.test(token)
      ? [token]
      : ['^' + token, '~' + token, '$' + token];
    for (const key of keys) {
      const choices = table.get(key) ?? [];
      if (!choices.some((choice) => compareMasks(choice, sequence) === 0))
        choices.push(sequence);
      table.set(key, choices);
    }
  }
  for (const choices of table.values()) choices.sort(compareMasks);
  tables.set(language, table);
}

function variants(language: string, input: string) {
  const output: bigint[][] = [];
  const table = tables.get(language);
  if (!table) return output;
  const chars = [...input];
  const visit = (start: number, prefix: bigint[]) => {
    if (output.length >= 10_000) return;
    if (start === chars.length) {
      output.push(prefix);
      return;
    }
    let span = '';
    let end = start;
    for (const character of chars.slice(start)) {
      end++;
      span += character;
      const marker = start === 0 ? '^' : end === chars.length ? '$' : '~';
      const choices = table.get(marker + span);
      if (choices) {
        for (const suffix of choices) visit(end, [...prefix, ...suffix]);
      } else if (end === start + 1) visit(end, prefix);
    }
  };
  visit(0, []);
  return output;
}

function relation(source: bigint[], target: bigint[]) {
  if (!source.length || !target.length) return false;
  let i = 0;
  let j = 0;
  for (;;) {
    const a = source[i];
    const b = target[j];
    if (a !== undefined && b !== undefined) {
      if (intersects(a, b)) {
        i++;
        j++;
        continue;
      }
      const aVowel = intersects(a, vowel);
      const bVowel = intersects(b, vowel);
      if (i > 0 && aVowel && !bVowel && intersects(source[i + 1] ?? 0n, b)) {
        i++;
        continue;
      }
      if (j > 0 && bVowel && !aVowel && intersects(target[j + 1] ?? 0n, a)) {
        j++;
        continue;
      }
    }
    if (i > 0 && a !== undefined && intersects(a, source[i - 1] ?? 0n)) {
      i++;
      continue;
    }
    if (j > 0 && b !== undefined && intersects(b, target[j - 1] ?? 0n)) {
      j++;
      continue;
    }
    if (a === undefined)
      return (
        b === undefined || (j + 1 === target.length && intersects(b, trailing))
      );
    if (b === undefined)
      return i + 1 === source.length && intersects(a, trailing);
    if (i > 0 && intersects(a, vowel) && !intersects(b, vowel)) i++;
    else if (j > 0 && intersects(b, vowel) && !intersects(a, vowel)) j++;
    else return false;
  }
}

const pairs = [
  ['ng', 'ங'],
  ['tc', 'ட்ச'],
  ['n', 'ஞ'],
  ['gn', 'ஞ'],
  ['l', 'இல'],
  ['a', 'ஒள'],
  ['k', 'க்'],
  ['ka', 'க்'],
  ['ke', 'க்'],
  ['k', 'அக்'],
  ['kk', 'க்'],
  ['kai', 'கர்'],
  ['a!b', 'அப'],
  ['a1b', 'அப'],
  ['1', '௧'],
  ['t', 'ற'],
  ['r', 'ற'],
  ['kok', 'கவக'],
  ['kao', 'கவ்'],
  ['ao', 'வ்'],
  ['b', '்'],
] as const;
const format = (values: bigint[][]) =>
  values.map((sequence) => sequence.map((unit) => `0x${unit.toString(16)}`));
const report = {
  sha256: { [engineDll]: sha256(dll), [modelPath]: sha256(bytes) },
  cappedVariantCount: variants('en', 'ng'.repeat(10)).length,
  probes: pairs.map(([source, target]) => {
    const left = variants('en', source);
    const right = variants('ta', target);
    return {
      source,
      target,
      sourceVariants: format(left),
      targetVariants: format(right),
      accepted: left.some((a) => right.some((b) => relation(a, b))),
    };
  }),
};
const reportDirectory = join(localReports, 'soundex');
await mkdir(reportDirectory, { recursive: true });
const reportPath = join(reportDirectory, 'probes.json');
await Bun.write(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(`Wrote ${reportPath}`);
