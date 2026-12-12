import { compileOfflineItrans } from '@research/native/offline-itrans';
import { expect, test } from 'bun:test';

const encoder = new TextEncoder();

function scheme(body: string) {
  return encoder.encode(
    '\ufeffVersion: 1.0\r\nName: Fixture\r\nusing classes\r\n' + body
  );
}

test('compiles class templates and preserves case and literal punctuation', () => {
  const decoder = compileOfflineItrans(
    scheme(
      [
        'class authored {',
        'b ங',
        'B ஞ',
        '}',
        'class symbols {',
        '# #',
        '}',
        'q{authored}x அ*ம்',
        '{symbols} *',
      ].join('\r\n')
    )
  );

  expect(decoder.name).toBe('Fixture');
  expect(decoder.transliterate('qbx#qBx')).toBe('அஙம்#அஞம்');
  expect(decoder.transliterate('qCx')).toBe('');
});

test('consumes the deepest trie path even when it has no output', () => {
  const { transliterate } = compileOfflineItrans(
    scheme('a A\nabc C\nb B\nx X\né E\n')
  );

  expect(transliterate('abx')).toBe('X');
  expect(transliterate('ab')).toBe('');
  expect(transliterate('abc!aé')).toBe('CAE');
});

test('rejects an unknown class and a missing class substitution', () => {
  expect(() => compileOfflineItrans(scheme('{unknown}v *'))).toThrow(
    'Invalid class expansion on line 4'
  );
  expect(() =>
    compileOfflineItrans(scheme('class c {\nb ம\n}\n{c}v ம'))
  ).toThrow('Invalid class expansion on line 7');
});
