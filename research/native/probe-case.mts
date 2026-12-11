import { Assets, engineDll, sha256 } from '@scripts/assets';
import { hex, peMetadata } from '@senkanthal/binary';

const dll = await new Assets().read(engineDll);
const digest = sha256(dll);
if (
  digest !== 'fbbbe82cec3490e41e5b2024dddede0fc5ea8272c0c195378149385448d3ae83'
) {
  throw new Error(
    'This probe requires the DLL identified in research/native/README.md'
  );
}
const pe = peMetadata(dll);
const view = new DataView(dll.buffer, dll.byteOffset, dll.byteLength);
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const lower = 0x101feaec;
const validator = 0x101fea8c;

function offset(address: number) {
  const rva = address - Number(pe.imageBase);
  const section = pe.sections.find(
    ({ rva: start, rawSize }) => rva >= start && rva < start + rawSize
  );
  if (!section) throw new Error('Address outside mapped PE sections');
  return section.rawOffset + rva - section.rva;
}

const byte = (address: number) => view.getUint8(offset(address));
const word = (address: number) => view.getUint16(offset(address), true);
const pointer = (address: number) => view.getUint32(offset(address), true);
const lowerStart = pointer(lower + 0x20);
const lowerStride = 1 << pointer(lower + 0x10);
const validStart = pointer(validator + 0x20);
const validStride = 1 << pointer(validator + 0x10);

function validPrefix(input: Uint8Array) {
  let row = 0;
  let consumed = 0;
  let complete = 0;
  for (const value of input) {
    const step = byte(validStart + row + value);
    if (step >= 0xf0) {
      if (step !== 0xf0 && step !== 0xf2) {
        throw new Error('Unexpected UTF-8 validator operation');
      }
      break;
    }
    row = step * validStride;
    consumed += 1;
    if (row === 0) complete = consumed;
  }
  return complete;
}

function repair(input: Uint8Array) {
  const output = input.slice();
  let position = 0;
  while (position < input.length) {
    position += validPrefix(input.subarray(position));
    if (position === input.length) break;
    output[position] = 0x20;
    position += 1;
  }
  return output;
}

// The four ASCII-run rows have identical transitions for non-ASCII bytes.
// Verify the one-byte fast-path output at every row, and the unchanged-byte
// transitions through the four ASCII-run rows.
function verifyRootRows() {
  for (const [index, row] of [0, 0x200, 0x400, 0x600].entries()) {
    for (let value = 0; value < 0x100; value += 1) {
      const slot = lowerStart + row + value;
      const action = byte(slot);
      if (value >= 0x80) {
        if (action !== byte(lowerStart + value)) {
          throw new Error('Non-ASCII transitions differ among root rows');
        }
        continue;
      }
      const ascii = byte(0x10155200 + value);
      if (ascii !== value) {
        if (action !== 0xfb || byte(slot + 0x100) !== ascii) {
          throw new Error('ASCII paths produce different mappings');
        }
      } else if (action !== (index === 3 ? 0xfd : (index + 1) * 8)) {
        throw new Error('Unexpected unchanged ASCII transition');
      }
    }
  }
}

// Returns the edit performed by the interpreter for one complete valid scalar.
function lowerScalar(input: Uint8Array) {
  let row = 0;
  for (const [index, value] of input.entries()) {
    const slot = lowerStart + row + value;
    const action = byte(slot);
    if (action < 0xf0) {
      row = action * lowerStride;
      continue;
    }
    if (index !== input.length - 1) {
      throw new Error('Lowercase operation precedes the end of a scalar');
    }
    const edit = (remove: number, ...tail: number[]) => ({
      action,
      slot,
      bytes: Uint8Array.from([
        ...input.slice(0, input.length - remove),
        ...tail,
      ]),
    });
    const data = (column: number) => byte(slot + column * lowerStride);
    switch (action) {
      case 0xf3:
        return edit(1, data(1));
      case 0xf4:
        return edit(2, data(2), data(1));
      case 0xf6:
        return edit(2, data(1));
      case 0xf7:
        return edit(3, data(1));
      case 0xf8:
        return edit(3, data(2), data(1));
      case 0xf9: {
        const stride = row < pointer(lower + 4) ? 0x100 : lowerStride;
        const record = pointer(lower + 0x24) + 4 * byte(slot + stride);
        const remove = byte(record);
        const length = byte(record + 1);
        if ((remove | length) & 0x80) {
          throw new Error('Unexpected flagged lowercase remap record');
        }
        const start = pointer(lower + 0x28) + word(record + 2);
        return edit(
          remove,
          ...Array.from({ length }, (_, i) => byte(start + i))
        );
      }
      case 0xfb:
        return edit(1, byte(slot + 0x100));
      default:
        throw new Error('Unexpected lowercase operation');
    }
  }
  const expectedRow = input.length === 1 ? 0x200 : 0;
  if (row !== expectedRow) throw new Error('Unexpected final lowercase row');
  return { action: 0xf1, slot: null, bytes: input };
}

function lowercase(input: Uint8Array) {
  const repaired = decode.decode(repair(input));
  return Array.from(repaired, (scalar) =>
    decode.decode(lowerScalar(encode.encode(scalar)).bytes)
  ).join('');
}

verifyRootRows();
const actions: Record<string, number> = {};
let changed = 0;
for (let point = 0; point <= 0x10ffff; point += 1) {
  if (point >= 0xd800 && point <= 0xdfff) continue;
  const input = encode.encode(String.fromCodePoint(point));
  if (validPrefix(input) !== input.length) {
    throw new Error('Validator rejected a Unicode scalar');
  }
  const result = lowerScalar(input);
  const action = result.action.toString(16);
  actions[action] = (actions[action] ?? 0) + 1;
  const output = Array.from(decode.decode(result.bytes));
  if (output.length !== 1)
    throw new Error('Unexpected number of output scalars');
  if (output[0]?.codePointAt(0) !== point) changed += 1;
}

const scalars = ['À', 'İ', 'Ⱥ', 'Σ', 'ẞ', 'K', '𐐀', 'க'];
const sequences = ['Iİıi', 'I\u0307', 'Σ', 'ΟΣ', 'ΟΣΑ', 'àabcdȺΣ'];
const malformed = [
  [0x41, 0xc2, 0x42],
  [0x41, 0xe2, 0x82],
  [0x41, 0xc0, 0xaf, 0x42],
  [0x41, 0xed, 0xa0, 0x80, 0x42],
];
console.log(
  JSON.stringify(
    {
      sha256: digest,
      actions,
      changed,
      scalars: scalars.map((input) => {
        const bytes = encode.encode(input);
        const result = lowerScalar(bytes);
        return {
          input,
          inputBytes: hex(bytes),
          output: decode.decode(result.bytes),
          outputBytes: hex(result.bytes),
          slot: result.slot?.toString(16),
          operation: result.action.toString(16),
        };
      }),
      sequences: sequences.map((input) => ({
        input,
        output: lowercase(encode.encode(input)),
      })),
      malformed: malformed.map((values) => {
        const input = Uint8Array.from(values);
        return {
          bytes: hex(input),
          repaired: hex(repair(input)),
          output: lowercase(input),
        };
      }),
    },
    null,
    2
  )
);
