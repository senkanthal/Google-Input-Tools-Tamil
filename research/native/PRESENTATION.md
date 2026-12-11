# Candidate collection and presentation

This trace uses the x86 PE32 plugin whose SHA-256 is
`fbbbe82cec3490e41e5b2024dddede0fc5ea8272c0c195378149385448d3ae83`.
Addresses are preferred-image VAs at base `0x10000000`. The evidence comes
from reading and disassembling the DLL as data.

## From decoder results to the candidate list

Candidate collection at `0x100a9680` makes one virtual call at
`0x100a9744` through slot `+4` of the chosen decoder. Each of the RTTI
identified canonical, completion and statistical ML vtables maps that slot
to `0x1003b6d0`. The slot walks the input tokens and calls the concrete
decoder's slot `+8`. [Decoder selection](MODES.md)

| Site                      | Observed behavior                                                                                                                                                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0x100aa1e0`              | Walks the returned 36-byte records in increasing address order, copies the candidate string into a second vector of 28-byte strings, and copies the word at record offset `+0x20` to a parallel vector. The collection step does not compare engine scores.                                                                    |
| `0x100a9782`–`0x100a97e6` | If the resulting vector is empty, inserts the string read from the IME input buffer by `0x100a3e50`, with zero in the parallel vector. The empty composition branch at `0x100a96cc` clears candidate state and skips this insertion.                                                                                           |
| `0x100a9817`–`0x100a98b8` | Compares the input-buffer string with the returned strings by byte comparison and length. The loop records whether an exact match exists.                                                                                                                                                                                      |
| `0x100a98c5`–`0x100a9b0b` | For a positive setting value `L` read from offset `+0x28`, if the result count is at least `L` and the input was absent, inserts the literal input before result `L - 1` (zero-based). It continues appending the remaining original results in order. When the count is smaller than `L`, there is no insertion at this step. |

In the insertion case, the original result at the boundary moves one
position later. The collection loop retains that result. Its bound is the
original vector count, independent of the insertion index.

## IPC pagination

`0x100a9240` calls collection, publishes the composition, then calls the
candidate publisher at `0x100aa331`. The publisher constructs an
RTTI-identified `ipc.proto.Message` and writes message type `0xc0` at
`0x100aa389`. The pinned upstream IPC declarations name `0xc0`
`SET_CANDIDATE_LIST`. `0x100a3d13` initializes the payload with the
RTTI-identified `ipc.proto.CandidateList` vtable. The separately recovered
IPC descriptor identifies the field numbers used in this comparison.
[Upstream IPC message declarations](https://github.com/google/google-input-tools/blob/fc9f11d80d957560f7accf85a5fc27dd23625f70/client/ipc/message_types_decl.h)

- `0x100aa639`–`0x100aa687` fills the total candidate count, page width,
  page height of one, selected candidate and page-start metadata. The
  compiled serializer at `0x100c6a6c`–`0x100c6aed` writes the corresponding
  fields 9–13.
- `0x100aa6b3`–`0x100aa70f` computes the number of entries for the page.
  The last page uses the remainder when the total is not a multiple of the
  internal page size.
- The append helper at `0x100b1880` supplies an `ipc.proto.Candidate` for
  each successive row. `0x100b31a0` reads the existing candidate text at
  `pageIndex × internalPageSize + rowIndex` and checks bounds. The publisher
  copies the text and increments the row counter at `0x100aaef3`–`0x100aaf10`.

The verified publisher loop preserves the collected list's page order.
It transfers candidate text and presentation metadata. The embedded
`Candidate` descriptor has fields for text, hints, commands and other
presentation data, with no numeric ranking field. [Engine ranking](RANKING.md)

## Reproduce

```powershell
bun run research:native rtti 'Decoder@'
bun run research:native rtti 'CandidateList@'
bun run research:native rtti 'Candidate@proto'
bun run research:native schema ime/goopy/ipc/protos/ipc.protodevel CandidateList
bun run research:native schema ime/goopy/ipc/protos/ipc.protodevel Candidate
bun run research:native disasm 0x100a9240 270
bun run research:native disasm 0x100a9680 1310
bun run research:native disasm 0x100aa1e0 288
bun run research:native disasm 0x100aa300 340
bun run research:native disasm 0x100aa5f0 2380
bun run research:native disasm 0x100b31a0 120
bun run research:native disasm 0x100c6800 850
```
