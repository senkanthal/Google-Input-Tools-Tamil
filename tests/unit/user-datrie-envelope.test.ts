import {
  createSyntheticUserDATrie,
  readUserDATrieEntries,
} from '@research/native/user-datrie';
import {
  decodeUserDATrieFile,
  decodeUserDictionaryFile,
  encodeUserDATrieFile,
  userDATrieFingerprint,
} from '@research/native/user-datrie-envelope';
import { expect, test } from 'bun:test';

const timestamp = 0x00000001657c62a1n;

test('matches a bitwise DATrie fingerprint calculation on authored bytes', () => {
  const bytes = new TextEncoder().encode('123456789');
  expect(userDATrieFingerprint()).toBe(0xab0547580daac74en);
  expect(userDATrieFingerprint(bytes.subarray(0, 4), bytes.subarray(4))).toBe(
    0x5a5471e180e83b7fn
  );
});

test('accepts the selector-zero placeholder and ignores its padding', () => {
  const header = Uint8Array.of(
    0xde,
    0xad,
    0xbe,
    0xef,
    0xa1,
    0x62,
    0x7c,
    0x65,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    0
  );
  const padded = new Uint8Array(0x100000);
  padded.set(header);
  padded[16] = 0xff;
  const expected = {
    selector: 0,
    headerWord: 0xefbeadde,
    timestamp,
    bytesRead: 16,
  } as const;
  expect(decodeUserDictionaryFile(header)).toEqual(expected);
  expect(decodeUserDictionaryFile(padded)).toEqual(expected);
  expect(decodeUserDictionaryFile(new Uint8Array(0x100000))).toEqual({
    selector: 0,
    headerWord: 0,
    timestamp: 0n,
    bytesRead: 16,
  });
  expect(() => decodeUserDATrieFile(header)).toThrow('no serialized DATrie');
  expect(() => decodeUserDictionaryFile(header.subarray(0, 15))).toThrow(
    'Truncated user dictionary wrapper'
  );
});

test('ignores the leading word of selector one but requires exact file consumption', () => {
  const file = encodeUserDATrieFile(timestamp, createSyntheticUserDATrie());
  new DataView(file.buffer).setUint32(0, 0xffffffff, true);
  expect(decodeUserDATrieFile(file).headerWord).toBe(0xffffffff);
  const withTrailer = new Uint8Array(file.length + 1);
  withTrailer.set(file);
  expect(() => decodeUserDictionaryFile(withTrailer)).toThrow(
    'Unexpected bytes after user DATrie payload'
  );
  file[12] = 2;
  expect(() => decodeUserDictionaryFile(file)).toThrow(
    'Unsupported user dictionary selector'
  );
});

test('round-trips a populated synthetic user DATrie file', () => {
  const file = encodeUserDATrieFile(timestamp, createSyntheticUserDATrie());
  const fields = new DataView(file.buffer, file.byteOffset, file.byteLength);
  expect(fields.getUint32(0, true)).toBe(1);
  expect(fields.getBigUint64(4, true)).toBe(timestamp);
  expect(fields.getUint32(12, true)).toBe(1);
  expect(new TextDecoder().decode(file.subarray(16, 24))).toBe('DICTION\0');

  const decoded = decodeUserDATrieFile(file);
  expect(decoded.timestamp).toBe(timestamp);
  expect(decoded.bytesRead).toBe(file.length);
  expect(readUserDATrieEntries(decoded.components)).toEqual([
    { source: 'tamil', target: 'தமிழ்', count: 7, isModified: true },
    { source: 'தமிழ்', target: 'tamil', count: 3, isModified: false },
  ]);
  expect(encodeUserDATrieFile(decoded.timestamp, decoded.components)).toEqual(
    file
  );
});

test('rejects truncated and modified synthetic user DATrie files', () => {
  const file = encodeUserDATrieFile(timestamp, createSyntheticUserDATrie());
  expect(() =>
    decodeUserDATrieFile(file.subarray(0, file.length - 1))
  ).toThrow();

  const envelopeTampered = file.slice();
  envelopeTampered[24] = envelopeTampered[24]! ^ 1;
  expect(() => decodeUserDATrieFile(envelopeTampered)).toThrow(
    'User DATrie envelope fingerprint mismatch'
  );

  const trieTampered = file.slice();
  trieTampered[trieTampered.length - 1] =
    trieTampered[trieTampered.length - 1]! ^ 1;
  expect(() => decodeUserDATrieFile(trieTampered)).toThrow(
    'User DATrie trie fingerprint mismatch'
  );
});
