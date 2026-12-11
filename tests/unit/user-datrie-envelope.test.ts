import {
  createSyntheticUserDATrie,
  readUserDATrieEntries,
} from '@research/native/user-datrie';
import {
  decodeUserDATrieFile,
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
