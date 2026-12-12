import { corpus } from '@senkanthal/engine/evaluate';
import { exampleModel, holdout } from '@senkanthal/engine/resources';
import { expect, test } from 'bun:test';

test('CLI supports JSON transliteration and rejects invalid numeric options', () => {
  const result = Bun.spawnSync([
    process.execPath,
    'scripts/cli.mts',
    'transliterate',
    'vanakkam',
    '--json',
  ]);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toContain('வணக்கம்');
  const invalid = Bun.spawnSync([
    process.execPath,
    'scripts/cli.mts',
    'transliterate',
    'vanakkam',
    '--limit=-1',
  ]);
  expect(invalid.exitCode).toBe(1);
  expect(invalid.stderr.toString()).toContain('integer');
});

test('CLI serves the same authored example and holdout used by the workbench', () => {
  expect(corpus).toBe(holdout);
  for (const [name, expected] of [
    ['example-model', exampleModel],
    ['holdout', holdout],
  ] as const) {
    const result = Bun.spawnSync([
      process.execPath,
      'scripts/cli.mts',
      'resources',
      name,
      '--assets=missing-private-asset-root',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout.toString())).toEqual(expected);
  }
});
