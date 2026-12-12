import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { compileOfflineSoundex } from '@research/native/offline-soundex';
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

// This probe starts at the Soundexer boundary, after alphabet transformation.
const modelPath = `${languagePack}/soundex_rules.bin`;
const assets = new Assets();
const [dll, bytes] = await Promise.all([
  assets.read(engineDll),
  assets.read(modelPath),
]);
const descriptors = recoverDescriptors(dll).map(({ descriptor }) => descriptor);
const model = decodeRecoveredModel('soundex_rules', bytes, descriptors);
const { variants, matches } = compileOfflineSoundex(model);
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
      accepted: matches('en', source, 'ta', target),
    };
  }),
};
const reportDirectory = join(localReports, 'soundex');
await mkdir(reportDirectory, { recursive: true });
const reportPath = join(reportDirectory, 'probes.json');
await Bun.write(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(`Wrote ${reportPath}`);
