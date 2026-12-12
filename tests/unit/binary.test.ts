import { createLookupFixture } from '@fixtures/binary';
import {
  detectFormat,
  hex,
  packedVarints,
  readUtf8,
  wireFields,
  wireTree,
  zigzag,
} from '@senkanthal/binary';
import {
  dictionaryHeader,
  lookupEntries,
  recoverDescriptors,
  segmentEntries,
} from '@senkanthal/google-model';
import { expect, test } from 'bun:test';

test('reads all supported wire types with offsets and raw bytes', () => {
  const input = Uint8Array.from([
    8, 150, 1, 17, 0, 0, 0, 0, 0, 0, 240, 63, 26, 2, 8, 1, 37, 0, 0, 128, 63,
  ]);
  const fields = Array.from(wireFields(input));
  expect(fields.map(({ wire }) => wire)).toEqual([0, 1, 2, 5]);
  expect(fields.map(({ offset }) => offset)).toEqual([0, 3, 12, 16]);
  expect(hex(Uint8Array.from(fields.flatMap(({ raw }) => [...raw])))).toBe(
    hex(input)
  );
  expect(fields[0]?.value).toBe(150n);
  expect(Array.from(packedVarints(Uint8Array.from([150, 1, 3])))).toEqual([
    150n,
    3n,
  ]);
  expect(zigzag(3n)).toBe(-2n);
  expect(wireTree(input)).toHaveLength(4);
});

test('rejects malformed and over-budget fields', () => {
  for (const data of [
    [0],
    [8],
    [8, ...Array(10).fill(255)],
    [10, 3, 0],
    [9, 0],
    [11],
  ]) {
    expect(() => Array.from(wireFields(Uint8Array.from(data)))).toThrow();
  }
  expect(() => wireTree(new Uint8Array(), 5)).toThrow();
  expect(() => readUtf8(Uint8Array.of(0xff))).toThrow();
  expect(detectFormat(Uint8Array.of(77, 90)).format).toBe('Invalid PE');
  expect(detectFormat(new TextEncoder().encode('தமிழ்')).encoding).toBe('utf-8');
});

test('checks lookup and segment record structure', () => {
  const lookup = createLookupFixture();
  expect(Array.from(lookupEntries(lookup))).toEqual([
    { offset: 0, source: 'a', target: 'b', weight: 1 },
  ]);
  const invalid = lookup.slice();
  invalid.set([0, 0, 128, 127], 9);
  expect(() => [...lookupEntries(invalid)]).toThrow();
  const segment = Uint8Array.from([
    10, 15, 10, 1, 97, 18, 8, 10, 1, 98, 21, 0, 0, 128, 63, 24, 1,
  ]);
  expect([...segmentEntries(segment)][0]?.candidates).toEqual([
    { target: 'b', probability: 1 },
  ]);
  expect(() => [...segmentEntries(segment.subarray(0, -1))]).toThrow();
});

test('validates a tagged descriptor and rejects an untagged path', () => {
  const name = new TextEncoder().encode('note.proto');
  const descriptor = Uint8Array.from([
    0,
    10,
    name.length,
    ...name,
    18,
    1,
    120,
    34,
    3,
    10,
    1,
    77,
    0,
  ]);
  expect(
    recoverDescriptors(descriptor, ['note.proto']).map(
      ({ offset, descriptor: d }) => [offset, d.package, d.messageType[0]?.name]
    )
  ).toEqual([[1, 'x', 'M']]);
  expect(recoverDescriptors(name, ['note.proto'])).toEqual([]);
});

test('reads a synthetic dictionary token table and rejects corrupt UTF-8', () => {
  const header = new Uint8Array(21);
  header.set([1, 3, 224, 174, 149]);
  new DataView(header.buffer).setUint32(5, 16, true);
  expect(dictionaryHeader(header)).toEqual({
    alphabet: ['க'],
    offset: 5,
    words: [16, 0, 0, 0],
    byteLengthMatchesRemainder: true,
  });
  header[2] = 255;
  expect(() => dictionaryHeader(header)).toThrow();
});
