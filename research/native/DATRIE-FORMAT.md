# Native user DATrie components

The selector-1 user dictionary in [the persistence trace](HISTORY-PERSISTENCE.md) stores three contiguous components after its 32-byte file envelope. The component layout below comes from the PE32 writers, readers, and cross-component checks. All multi-byte fields are little-endian. Header offsets in this document exclude the 16-byte component prefix.

## Component boundaries

Each component begins with an eight-byte NUL-terminated marker followed by an eight-byte integrity word. The integrity word covers the fixed header and the body. The declared body extents determine where each component ends.

| Order | Marker      | Header bytes | Body bytes                                   | Native writer / reader      |
| ----- | ----------- | -----------: | -------------------------------------------- | --------------------------- |
| 1     | `P-TABLE\0` |       `0x10` | Byte extent at header `+0x08`                | `0x100e3610` / `0x100e3280` |
| 2     | `P-TABLE\0` |       `0x08` | Four times the slot count at header `+0x04`  | `0x100e4410` / `0x100e3bb0` |
| 3     | `DA-TRIE\0` |      `0x218` | Eight times the cell count at header `+0x0c` | `0x100e1510` / `0x100e0de0` |

The trie reader requires a cell count from `0x100` through `0x1fffffff` and an alphabet size from 1 through `0x100` (`0x100e0eb4`–`0x100e0edd`). The three component readers recompute and compare the integrity words at `0x100e339e`, `0x100e3caf`, and `0x100e0f62`. The outer parser calls the structural check `0x100dd7d0` after verifying its own integrity word.

## Packed records

The first component contains records in a byte buffer. The writer at `0x100e2ed0` appends a `u16` with `(payload_length << 2) | 1`, copies the payload immediately after it, and rounds each record including its length word up to the next multiple of four. The header word at `+0x04` is the used byte extent, `+0x08` is the serialized extent rounded up to eight bytes, and `+0x0c` is the record count. The structural pass at `0x100e2f80` checks the active tag, positive lengths, record alignment, and the record count against the used extent. The codec preserves the first header word as bytes.

The entry serializer at `0x100db1c0`, entry reader at `0x100db4c0`, and row enumeration at `0x100dd93a` establish the payload layout.

| Payload offset | Field                                                              |
| -------------: | ------------------------------------------------------------------ |
|         `0x00` | Byte initialized to zero by the entry writer                       |
|         `0x01` | Source byte length                                                 |
|         `0x02` | Two-byte target byte length                                        |
|         `0x04` | Four-byte word with count in bits 0–30 and `is_modified` in bit 31 |
|         `0x08` | Source bytes followed immediately by target bytes                  |

Insertion checks a source length of 1 through 64 bytes, a nonempty target, and a combined payload length of at most `0x3fff` at `0x100dccb3`–`0x100dccfe`.

Removing an entry or a source range updates the index and trie without removing its packed bytes (`0x100dd070`–`0x100dd151`, `0x100dd160`–`0x100dd1e6`). The writer at `0x100dd500` serializes the current packed component. The row reader exposes only records referenced by active index slots, and re-encoding preserves the unreferenced bytes. See [index mutation](DATRIE-MUTATION.md) and [trie cell mutation](DATRIE-CELLS.md).

## Record index

The second component is an array of four-byte words. Slots 0 and 1 are reserved, and the fresh table at `0x100dc1be`–`0x100dc1cb` initializes them to `[2, 0]`. For slot indices at least 2, bit 31 identifies active values and bits 0–30 are offsets to a length word in the first component. `0x100e43b0` enumerates active slots in increasing slot order, and `0x100e45c0` removes the active flag before returning the offset. Consecutive entries in the same source's range retain their serialized index order.

`0x100e4240` follows the free-range chain from slot 0. The descriptor word at a range start has bit 31 clear. Bits 2–30 give the next range's start index and zero ends the chain (`0x100e4702`–`0x100e4712`). Bits 0–1 store a length up to two slots. Value 3 indicates the full length is stored at range start `+2` (`0x100e469c`–`0x100e46b7`). The writer at `0x100e4c44`–`0x100e4c76` also records the preceding free range's start in the successor's second slot when that successor spans at least two slots. The row reader validates the forward chain against the slot count and reads active spans in serialized order.

## Double-array trie

The third header sets the wildcard byte at `+0x04` to `0x2a` in initialization, and increments the distinct key count at `+0x08` when insertion creates a new path. Header `+0x10` stores the alphabet size, `+0x14` starts a 256-byte table mapping alphabet ordinals to input bytes, and `+0x114` starts its byte-to-ordinal inverse. The constructor initializes these tables at `0x100e0b9d`–`0x100e0c36`. The codec preserves remaining header bytes without interpreting them.

Each cell is an eight-byte pair of signed 32-bit words conventionally called base and check. Cell 1 is the root. The exact lookup at `0x100e1260` follows a literal input byte to `base(parent) + byte` and requires that the destination check equals the parent cell index. The length-exhausted case follows byte zero. The same zero-byte transition is visible at `0x100e1a81`–`0x100e1a96`. The wildcard routine uses the header's forward table to choose input bytes and then adds the selected byte to the base at `0x100e1b03`–`0x100e1b19`.

A terminal cell's base, read as a 32-bit bit pattern, packs the first record slot in the high 20 bits and the number of contiguous slots for that source in the low 12 bits. The writer at `0x100dcf61`–`0x100dcf6b` and the splitter at `0x100dded2`–`0x100ddee1` show both operations. `0x100dd7d0` compares the trie value against the range observed from the index and compares the number of distinct sources to the terminal count returned by `0x100e13d0`.

Cell 0 anchors the trie free list. A free cell stores negated previous and next indices in base and check. The constructor initializes the links at `0x100e2b40` and the checker at `0x100e2d90` verifies reciprocal links. `0x100e2c15`–`0x100e2c52` requires every occupied cell's check ancestry to reach the root in at most 65 links, including the terminal byte when present. This also rejects disconnected cycles on branches without terminals.

## Synthetic round trip

The research codec in [user-datrie.ts](user-datrie.ts) builds a fixture with the entries below and a 256-cell trie. Its tests verify component boundaries, raw byte transitions, terminal ranges, record offsets, UTF-8 decoding, and rejection of malformed framing or links. The full-file test also verifies the integrity words through the envelope codec.

| Source | Target | Count | Modified |
| ------ | ------ | ----: | -------- |
| tamil  | தமிழ்   |     7 | Yes      |
| தமிழ்   | tamil  |     3 | No       |

The fixtures are independently authored. Additional cases cover a source with multiple targets, sources that share a trie prefix, and one-slot, two-slot and extended free index ranges. The byte-level encoder preserves the supplied component headers and bodies. The row reader checks the literal UTF-8 path and the linked records, index and trie data. The [wildcard trace](DATRIE-WILDCARD.md) covers forward exact queries on synthetic dictionaries. Native allocator execution and interoperability with a native-written file remain unverified.

## Reproduce locally

Use the [static analysis setup](README.md#reproduce-locally) for the disassembly commands.

```powershell
bun run research:native words 0x101c3758 16
bun run research:native disasm 0x100e3610 155
bun run research:native disasm 0x100e4410 150
bun run research:native disasm 0x100e1510 174
bun run research:native disasm 0x100e3280 430
bun run research:native disasm 0x100e3bb0 374
bun run research:native disasm 0x100e0de0 430
bun run research:native disasm 0x100e2ed0 170
bun run research:native disasm 0x100db1c0 230
bun run research:native disasm 0x100e45c0 95
bun run research:native disasm 0x100e4240 350
bun run research:native disasm 0x100e4660 102
bun run research:native disasm 0x100e46d0 83
bun run research:native disasm 0x100e4c44 56
bun run research:native disasm 0x100dc1be 24
bun run research:native disasm 0x100e0b10 304
bun run research:native disasm 0x100e1260 155
bun run research:native disasm 0x100e2bb0 576
bun run research:native disasm 0x100dd7d0 930
bun run research:native disasm 0x100dde30 220
bun test tests/unit/user-datrie.test.ts tests/unit/user-datrie-envelope.test.ts
```
