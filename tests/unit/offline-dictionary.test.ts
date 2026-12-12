import { createIndexedDictionaryFixture } from '@fixtures/binary';
import { OfflineWordDictionary } from '@research/native/offline-dictionary';
import { expect, test } from 'bun:test';

function varint(value: number) {
  const bytes = [];
  while (value >= 128) {
    bytes.push((value & 127) | 128);
    value >>>= 7;
  }
  bytes.push(value);
  return bytes;
}

function dictionary(
  entries: readonly (readonly [text: string, score: number])[],
  normalize?: (text: string) => string
) {
  const alphabet = ['z', 'a', '🐈'];
  const blocks: number[][] = [];
  for (let index = 0; index < entries.length; index += 2) {
    const block = [];
    let previous: number[] = [];
    for (const [text, score] of entries.slice(index, index + 2)) {
      const key = Array.from(text, (character) => alphabet.indexOf(character));
      let shared = 0;
      while (shared < key.length && key[shared] === previous[shared]) shared++;
      const suffix = key.slice(shared);
      const payload = varint(score);
      block.push(
        ...varint(shared),
        ...varint(suffix.length),
        ...suffix,
        ...varint(payload.length),
        ...payload
      );
      previous = key;
    }
    blocks.push(block);
  }
  return new OfflineWordDictionary(
    createIndexedDictionaryFixture({
      alphabet,
      blocks,
      recordCount: entries.length,
      blockStride: 2,
    }),
    normalize
  );
}

test('returns signed exact weights before summing prefix matches by token gap', () => {
  const model = dictionary(
    [
      ['z', 7],
      ['zaa', 129],
      ['za' + 'a'.repeat(32), 6],
      ['za🐈', 9],
      ['🐈', 0xffff_ffff],
    ],
    (text) => text.toLowerCase()
  );

  expect(model.reweight('Z')).toEqual({ text: 'z', weight: 7 });
  expect(model.reweight('ZA')).toEqual({ text: 'za', weight: 74 });
  expect(model.reweight('🐈')).toEqual({ text: '🐈', weight: -1 });
  expect(model.reweight('x')).toBeUndefined();
  expect(model.reweight('')).toBeUndefined();
});

test('completions use strict prefixes and prefer the larger encoded key on weight ties', () => {
  const model = dictionary([
    ['z', 100],
    ['za', 30],
    ['z🐈', 30],
  ]);
  expect(model.complete([{ text: 'z', tag: 0 }], 1)).toEqual([
    { text: 'z🐈', score: 30, tag: 1 },
  ]);
});

test('uses encoded candidate length and UTF-8 seed length for completion penalty', () => {
  const long = 'z' + 'a'.repeat(6);
  const model = dictionary([
    ['z', 100],
    [long, 80],
    ['z🐈', 30],
  ]);
  const seeds = [{ text: 'z', tag: 0 }];
  expect(model.complete(seeds, 2)).toEqual([
    { text: 'z🐈', score: 30, tag: 1 },
    { text: long, score: 20, tag: 1 },
  ]);
  expect(model.complete(seeds, 1, false)).toEqual([
    { text: long, score: 80, tag: 1 },
  ]);
});
