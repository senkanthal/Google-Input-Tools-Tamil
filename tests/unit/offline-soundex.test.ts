import { compileOfflineSoundex } from '@research/native/offline-soundex';
import { expect, test } from 'bun:test';

const soundex = compileOfflineSoundex({
  soundexClass: [
    { soundLabel: ['K', 'X'] },
    { soundLabel: ['N'] },
    { soundLabel: ['v', '.v', 'a'] },
    { soundLabel: ['a', '.vie'] },
    { soundLabel: ['.z', '.S'] },
  ],
  ruleSet: [
    {
      language: 'left',
      rule: [
        { token: 'k', soundLabel: 'K' },
        { token: 'n', soundLabel: 'N' },
        { token: 'g', soundLabel: 'K' },
        { token: 'g', soundLabel: 'N' },
        { token: 'a', soundLabel: 'a' },
        { token: 'v', soundLabel: 'v' },
        { token: '1', soundLabel: '1' },
        { token: '^kn', soundLabel: 'X' },
        { token: '^kn', soundLabel: 'K' },
      ],
    },
    {
      language: 'right',
      rule: [
        { token: 'க', soundLabel: 'K' },
        { token: 'ந', soundLabel: 'N' },
        { token: 'அ', soundLabel: 'a' },
        { token: '்', soundLabel: '.S' },
        { token: '$ம்', soundLabel: 'N' },
      ],
    },
  ],
});

test('enumerates depth-first variants, distinct equivalent masks and anchored alternatives', () => {
  expect(soundex.variants('left', 'kn')).toEqual([[1n, 2n], [1n]]);
  expect(soundex.variants('left', 'k!n1')).toEqual([[1n, 2n]]);
  expect(soundex.variants('right', 'ம்')).toEqual([[]]);
  expect(soundex.variants('right', 'கம்')).toEqual([[1n], [1n, 2n]]);
  expect(soundex.variants('missing', 'k')).toEqual([]);
  expect(soundex.variants('left', 'g'.repeat(14))).toHaveLength(10_000);
});

test('compares masks with silent labels, repeated units and the trailing exception', () => {
  const accepts = (source: string, target: string) =>
    soundex.matches('left', source, 'right', target);
  expect(accepts('kk', 'க்')).toBe(true);
  expect(accepts('ka', 'க்')).toBe(true);
  expect(accepts('kv', 'க்')).toBe(false);
  expect(accepts('k', 'அக்')).toBe(false);
  expect(accepts('1', '்')).toBe(false);
});
