import {
  decodeUserDATrieComponents,
  encodeUserDATrieComponents,
  type UserDATrieComponents,
} from '@research/native/user-datrie';

const magic = new TextEncoder().encode('DICTION\0');
const wrapperSize = 0x10;
const headerSize = wrapperSize + 0x10;
const fingerprintPolynomial = 0xab0547580daac74en;
const fingerprintTable = Array.from({ length: 256 }, (_, byte) => {
  let remainder = BigInt(byte);
  for (let bit = 0; bit < 8; bit++) {
    const polynomial = remainder & 1n ? fingerprintPolynomial : 0n;
    remainder = (remainder >> 1n) ^ polynomial;
  }
  return remainder;
});

export function userDATrieFingerprint(...parts: Uint8Array[]): bigint {
  let remainder = fingerprintPolynomial;
  for (const part of parts) {
    for (const byte of part) {
      const index = Number(remainder & 0xffn) ^ byte;
      remainder = (remainder >> 8n) ^ fingerprintTable[index]!;
    }
  }
  return remainder;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function withFingerprints(
  components: UserDATrieComponents
): UserDATrieComponents {
  function hash(component: UserDATrieComponents['records']) {
    return {
      ...component,
      integrity: userDATrieFingerprint(component.header, component.body),
    };
  }
  return {
    records: hash(components.records),
    index: hash(components.index),
    trie: hash(components.trie),
  };
}

function outerFingerprint(components: UserDATrieComponents): bigint {
  const digests = new Uint8Array(24);
  const fields = view(digests);
  fields.setBigUint64(0, components.records.integrity, true);
  fields.setBigUint64(8, components.index.integrity, true);
  fields.setBigUint64(16, components.trie.integrity, true);
  return userDATrieFingerprint(digests);
}

export function encodeUserDATrieFile(
  timestamp: bigint,
  components: UserDATrieComponents
): Uint8Array {
  if (BigInt.asUintN(64, timestamp) !== timestamp) {
    throw new RangeError(
      'User DATrie timestamp is outside the unsigned 64-bit range'
    );
  }
  const checksummed = withFingerprints(components);
  const payload = encodeUserDATrieComponents(checksummed);
  const file = new Uint8Array(headerSize + payload.length);
  const fields = view(file);
  fields.setUint32(0, 1, true);
  fields.setBigUint64(4, timestamp, true);
  fields.setUint32(12, 1, true);
  file.set(magic, 16);
  fields.setBigUint64(24, outerFingerprint(checksummed), true);
  file.set(payload, headerSize);
  return file;
}

interface UserDictionaryHeader {
  headerWord: number;
  timestamp: bigint;
  bytesRead: number;
}

interface PopulatedUserDATrieFile extends UserDictionaryHeader {
  selector: 1;
  components: UserDATrieComponents;
}

/** Parses the native wrapper and verifies component framing and fingerprints. */
export function decodeUserDictionaryFile(
  bytes: Uint8Array
): (UserDictionaryHeader & { selector: 0 }) | PopulatedUserDATrieFile {
  if (bytes.length < wrapperSize)
    throw new RangeError('Truncated user dictionary wrapper');
  const fields = view(bytes);
  const headerWord = fields.getUint32(0, true);
  const timestamp = fields.getBigUint64(4, true);
  const selector = fields.getUint32(12, true);
  if (selector === 0)
    return { selector, headerWord, timestamp, bytesRead: wrapperSize };
  if (selector !== 1) throw new Error('Unsupported user dictionary selector');
  if (bytes.length < headerSize)
    throw new RangeError('Truncated user DATrie header');
  if (!magic.every((byte, index) => bytes[wrapperSize + index] === byte)) {
    throw new Error('Invalid populated user DATrie header');
  }
  const { components, bytesRead } = decodeUserDATrieComponents(
    bytes,
    headerSize
  );
  if (headerSize + bytesRead !== bytes.length) {
    throw new Error('Unexpected bytes after user DATrie payload');
  }
  const checksummed = withFingerprints(components);
  for (const key of ['records', 'index', 'trie'] as const) {
    if (components[key].integrity !== checksummed[key].integrity) {
      throw new Error(`User DATrie ${key} fingerprint mismatch`);
    }
  }
  if (fields.getBigUint64(24, true) !== outerFingerprint(checksummed)) {
    throw new Error('User DATrie envelope fingerprint mismatch');
  }
  return {
    selector,
    headerWord,
    timestamp,
    components,
    bytesRead: headerSize + bytesRead,
  };
}

export function decodeUserDATrieFile(
  bytes: Uint8Array
): PopulatedUserDATrieFile {
  const decoded = decodeUserDictionaryFile(bytes);
  if (decoded.selector === 0)
    throw new Error('User dictionary has no serialized DATrie');
  return decoded;
}
