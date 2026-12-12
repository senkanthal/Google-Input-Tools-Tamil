import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createIndexedDictionaryFixture } from '@fixtures/binary';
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

test('offline CLI ranks an authored pack with alphabet, dictionary and Soundex data and loads its ITRANS scheme', () => {
  const root = mkdtempSync(join(tmpdir(), 'senkanthal-ml-'));
  const pack = join(root, 'GoogleInputTamil');
  const field = (tag: number, bytes: ArrayLike<number> & Iterable<number>) => [
    tag,
    bytes.length,
    ...bytes,
  ];
  const text = (tag: number, value: string) =>
    field(tag, new TextEncoder().encode(value));
  const weight = (tag: number, score: number) => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setFloat32(0, score, true);
    return [tag, ...bytes];
  };
  try {
    mkdirSync(pack);
    writeFileSync(
      join(pack, 'lookups_dictionary.bin'),
      Uint8Array.from(
        field(10, [...text(10, 'ka'), ...text(18, 'கொ'), ...weight(29, 10)])
      )
    );
    writeFileSync(
      join(pack, 'segment_mappings.bin'),
      Uint8Array.from([
        ...field(10, [
          ...text(10, 'ka'),
          ...field(18, [...text(10, 'ங'), ...weight(21, 1.5)]),
          ...field(18, [...text(10, 'ம'), ...weight(21, 3)]),
          ...field(18, [...text(10, 'கொ'), ...weight(21, 4.5)]),
          ...field(18, [...text(10, 'invalid'), ...weight(21, 100)]),
          24,
          1,
          ...weight(37, 7),
        ]),
        ...field(10, [
          ...text(10, 'k'),
          ...field(18, [...text(10, 'க'), ...weight(21, 0.5)]),
          24,
          0,
          ...weight(37, 1),
        ]),
        ...field(10, [
          ...text(10, 'a'),
          ...field(18, [...text(10, 'ங'), ...weight(21, 0.5)]),
          24,
          2,
          ...weight(37, 1),
        ]),
      ])
    );
    const alphabetCharacter = (ch: string, kind: number, label?: string) =>
      field(18, [...text(10, ch), 24, kind, ...(label ? text(66, label) : [])]);
    writeFileSync(
      join(pack, 'source_alphabet.bin'),
      Uint8Array.from([
        ...text(10, 'en'),
        ...alphabetCharacter('k', 1),
        ...alphabetCharacter('a', 1),
      ])
    );
    writeFileSync(
      join(pack, 'target_alphabet.bin'),
      Uint8Array.from([
        ...text(10, 'ta'),
        ...alphabetCharacter('க', 1),
        ...alphabetCharacter('ங', 1),
        ...alphabetCharacter('்', 4, 'VOWEL_SUPPRESSOR'),
        ...field(42, [...text(10, '[கொொமங்]+'), 16, 1, 24, 1]),
        ...field(50, [...text(10, '\u0bc6\u0bbe'), ...text(18, '\u0bca')]),
      ])
    );
    const soundexRule = (language: string, token: string) =>
      field(18, [
        ...text(10, language),
        ...field(18, [...text(10, token), ...text(18, 'A')]),
      ]);
    writeFileSync(
      join(pack, 'soundex_rules.bin'),
      Uint8Array.from([
        ...field(10, text(10, 'A')),
        ...soundexRule('en', 'ka'),
        ...soundexRule('ta', 'ங'),
      ])
    );
    writeFileSync(
      join(pack, 'dictionary.raw'),
      createIndexedDictionaryFixture({
        alphabet: ['ம', 'ங'],
        blocks: [[0, 1, 0, 1, 2, 0, 2, 1, 0, 1, 7]],
        recordCount: 2,
        blockStride: 2,
      })
    );
    mkdirSync(join(pack, 'schemes'));
    writeFileSync(
      join(pack, 'schemes', 'ITRANS_ta.scm'),
      'Version: 1.0\nName: ITRANS\nusing classes\nkA கொ\n'
    );

    const decode = (mode: string, source: string, ...options: string[]) => {
      const result = Bun.spawnSync([
        process.execPath,
        'scripts/cli.mts',
        'native',
        mode,
        source,
        '--assets',
        root,
        ...options,
      ]);
      expect(result.stderr.toString()).toBe('');
      expect(result.exitCode).toBe(0);
      return JSON.parse(result.stdout.toString());
    };
    expect(decode('ml', 'ka', '--limit', '3')).toEqual([
      { text: 'கொ', score: 10 },
      { text: 'ங', score: 5 },
      { text: 'ம', score: 4 },
    ]);
    expect(
      decode('ml', 'ka').map(({ text }: { text: string }) => text)
    ).toEqual(['கொ', 'ங', 'ம', 'கங', 'க்ங']);
    expect(decode('ml', 'ka', '--completions', '1').at(-1)).toEqual({
      text: 'ஙம',
      score: 7,
    });
    expect(decode('itrans', 'kA')).toEqual({ scheme: 'ITRANS', text: 'கொ' });
  } finally {
    rmSync(root, { recursive: true });
  }
});
