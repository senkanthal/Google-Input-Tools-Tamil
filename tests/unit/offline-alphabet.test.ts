import { compileOfflineAlphabet } from '@research/native/offline-alphabet';
import { expect, test } from 'bun:test';

test('reconstructs alphabet groups, validator expectations and join boundary classes', () => {
  const alphabet = compileOfflineAlphabet({
    languageCode: 'test',
    character: [
      { ch: 'b', characterClass: 1 },
      { ch: 'y', characterClass: 8 },
      { ch: 'a', characterClass: 2 },
      { ch: '்', characterClass: 5, label: 'VOWEL_SUPPRESSOR' },
      { ch: ']', characterClass: 7, label: 'ENDING' },
      { ch: '𝕏', characterClass: 7, label: 'ENDING' },
    ],
    validators: [
      {
        regex: '%CONSONANT%(%VOWEL_SUPPRESSOR%%CONSONANT%)?%ENDING%',
        fullMatch: true,
        matchResult: true,
      },
      { regex: '்b\\]', matchResult: false },
    ],
    canonicalPatterns: [],
    normalizationRules: [],
  });
  expect(alphabet.language).toBe('test');
  expect(alphabet.vowelSuppressor).toBe('்');
  expect(alphabet.validate('b்b𝕏')).toBe(true);
  expect(alphabet.validate('b]')).toBe(true);
  expect(alphabet.validate('b]\n')).toBe(false);
  expect(alphabet.validate('b்b]')).toBe(false);
  expect(alphabet.validate('b்𝕏')).toBe(false);
  expect([undefined, 'a', 'b', 'y', 'z'].map(alphabet.canJoinBoundary)).toEqual(
    [false, false, true, true, false]
  );
});

test('applies ordered canonical rewrites separately from dictionary normalization', () => {
  const alphabet = compileOfflineAlphabet({
    languageCode: 'test',
    character: [],
    validators: [],
    canonicalPatterns: [
      { sourcePattern: 'xy', targetPattern: 'z' },
      { sourcePattern: 'z', targetPattern: '$&!' },
    ],
    normalizationRules: [{ sourcePattern: 'y' }],
  });
  expect(alphabet.canonicalize('xy-xy')).toBe('$&!-$&!');
  expect(alphabet.normalize('xy-xy')).toBe('x-x');
  expect(alphabet.validate('any')).toBe(true);
});
