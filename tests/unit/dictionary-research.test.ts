import { IndexedDictionary } from '@senkanthal/google-model/dictionary';
import { expect, test } from 'bun:test';

function dictionary(blocks: number[][], size: number, stride = 2) {
  const alphabet = [2, 1, 122, 4, 240, 159, 144, 136];
  const indexAt = alphabet.length + 20;
  const dataAt = indexAt + 4 * blocks.length;
  const bytes = new Uint8Array(
    dataAt + blocks.reduce((size, block) => size + block.length, 0)
  );
  bytes.set(alphabet);
  const view = new DataView(bytes.buffer);
  view.setUint32(alphabet.length, bytes.length - alphabet.length, true);
  view.setUint32(alphabet.length + 4, blocks.length, true);
  view.setUint32(alphabet.length + 8, stride, true);
  view.setUint32(alphabet.length + 12, size, true);
  view.setInt32(alphabet.length + 16, -1, true);
  let at = dataAt;
  blocks.forEach((block, index) => {
    view.setUint32(indexAt + index * 4, at - dataAt, true);
    bytes.set(block, at);
    at += block.length;
  });
  return bytes;
}

const records = [
  [0, 1, 0, 1, 7, 1, 1, 0, 2, 129, 1],
  [0, 2, 0, 1, 1, 51, 0, 1, 1, 1, 49],
  [0, 2, 1, 0, 1, 32],
];

test('searches token order and crosses block boundaries within the requested limit', () => {
  const bytes = dictionary(records, 5);
  const enclosingBytes = new Uint8Array(bytes.length + 8);
  enclosingBytes.set(bytes, 5);
  const model = new IndexedDictionary(
    enclosingBytes.subarray(5, 5 + bytes.length)
  );

  expect(model.alphabet).toEqual(['z', '🐈']);
  expect(model.size).toBe(5);
  expect(model.lookup('zz')).toEqual({ word: 'zz', value: 129 });
  expect(model.lookup('z🐈')).toEqual({ word: 'z🐈', value: 51 });
  expect(model.lookup('zz🐈')).toBeNull();
  expect(model.lookup('a')).toBeNull();
  expect(model.lookup('')).toBeNull();
  expect(model.prefix('z', 3)).toEqual([
    { word: 'z', value: 7 },
    { word: 'zz', value: 129 },
    { word: 'z🐈', value: 51 },
  ]);
  expect(model.prefix('🐈', 1)).toEqual([{ word: '🐈', value: 49 }]);
  expect(model.prefix('🐈', 9)).toEqual([
    { word: '🐈', value: 49 },
    { word: '🐈z', value: 32 },
  ]);
  expect(model.prefix('', 1)).toEqual([{ word: 'z', value: 7 }]);
  expect(model.prefix('🐈', 0)).toEqual([]);
  expect(model.entries(3, 9)).toEqual([
    { word: '🐈', value: 49 },
    { word: '🐈z', value: 32 },
  ]);
  expect(model.entries(5, 9)).toEqual([]);
  expect(() => model.entries(-1, 1)).toThrow(RangeError);
  expect(() => model.prefix('z', Infinity)).toThrow(RangeError);
});

test('validates two-byte token lengths and three-byte values', () => {
  const model = new IndexedDictionary(
    dictionary(
      [
        [
          0,
          128,
          1,
          ...Array<number>(128).fill(0),
          1,
          1,
          128,
          1,
          1,
          1,
          3,
          128,
          128,
          1,
        ],
      ],
      2
    )
  );
  expect(model.lookup('z'.repeat(128) + '🐈')).toEqual({
    word: 'z'.repeat(128) + '🐈',
    value: 16384,
  });
  expect(model.validate()).toEqual({
    records: 2,
    blocks: 1,
    minKeyLength: 128,
    maxKeyLength: 129,
    maxPrefixLength: 128,
    maxSuffixLength: 128,
    minValue: 1,
    maxValue: 16384,
    payloadLengths: { 1: 1, 3: 1 },
  });
});

test('rejects broken boundaries, key order, and integer encodings', () => {
  const invalidBlocks = [
    [0, 1, 0, 1, 2, 0],
    [0, 1, 2, 1, 3],
    [0, 1, 1, 2, 129, 0],
    [0, 1, 1, 1, 128],
    [0, 1, 1, 2, 1, 2],
    [0, 1, 1, 1, 5, 2, 1, 0, 1, 4],
    [0, 1, 0, 1, 7, 0, 2, 0, 1, 1, 2],
  ];
  for (const [index, block] of invalidBlocks.entries()) {
    const model = new IndexedDictionary(
      dictionary([block], index >= 5 ? 2 : 1)
    );
    expect(() => model.validate()).toThrow(RangeError);
  }

  const model = new IndexedDictionary(
    dictionary(
      [
        [0, 1, 1, 1, 9],
        [0, 1, 0, 1, 5],
      ],
      2,
      1
    )
  );
  expect(() => model.validate()).toThrow(RangeError);
});
