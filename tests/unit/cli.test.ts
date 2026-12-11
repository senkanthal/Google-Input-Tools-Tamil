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
