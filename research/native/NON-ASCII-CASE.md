# Native UTF-8 lowercasing

The [Statistical ML token conversion](SOUNDEX-INPUTS.md#source-string) lowercases the input before segment expansion and candidate selection. The wrapper at `0x100e8d30` passes the string's pointer and byte length to `0x100e8a20`. This path uses two fixed UTF-8 tables and takes no locale argument.

## Validation and repair

`0x100e8a84` calls the validator at `0x100f1790`. Its descriptor at `0x101fea8c` points to transitions at `0x10146780`, with a row stride of 256 bytes and a complete-state extent of 256 bytes. The validator returns the longest accepted prefix, backing up to the start of a rejected or incomplete sequence at `0x100f18e7`–`0x100f1948`.

If the prefix is shorter than the input, `0x100e8b6f` copies the input into a temporary string and calls the repair path via `0x100e89b0` and `0x100e8970`. The repair loop at `0x100f19c4`–`0x100f19fb` replaces one byte at the rejection point with ASCII space and resumes validation at the next byte. It copies each accepted span unchanged and preserves the original byte length. `0x100e8b9b` recursively calls the lowercase wrapper on the repaired bytes.

| Input bytes      | Repaired bytes   | Lowercased bytes |
| ---------------- | ---------------- | ---------------- |
| `41 c2 42`       | `41 20 42`       | `61 20 62`       |
| `41 e2 82`       | `41 20 20`       | `61 20 20`       |
| `41 c0 af 42`    | `41 20 20 42`    | `61 20 20 62`    |
| `41 ed a0 80 42` | `41 20 20 20 42` | `61 20 20 20 62` |

## Case conversion

The driver at `0x100f1fc0` runs the [ASCII fast path](SOUNDEX-INPUTS.md#source-string) and calls `0x100f1a90` at `0x100f2061` for the remainder. The lowercase descriptor at `0x101feaec` sets a 64-byte row stride and a complete-state extent of `0x740` bytes. Its pointers at offsets `+0x20`, `+0x24`, and `+0x28` reference the transition bytes at `0x10149c10`, four-byte remap records at `0x1014bf90`, and replacement bytes at `0x1014c040`.

At `0x100f1b50` the interpreter copies each input byte and reads the transition for that byte in the current row. Values below `0xf0` select the next row relative to the transition base. The handlers selected through the jump table at `0x100f1e34` overwrite trailing bytes and restart from the root. A remap record encodes the number of trailing bytes to remove, the replacement byte count, and a little-endian offset into the replacement bytes. For `Ⱥ`, the action byte at `0x1014a90a` is `0xf9` and the byte one row later selects record zero. That record reads `02 03 00 00` and the replacement begins with `e2 b1 a5`. The wrapper retries with a larger destination when the driver returns `0xef`, at `0x100e8c5f`–`0x100e8c9f`.

The local probe walked all 1,112,064 Unicode scalar values. The validator accepted their UTF-8 encodings, and each lowercase result contained one scalar. The table changes 1,038 scalars, including 26 ASCII capitals. The other scalars pass through unchanged.

| Input       | Output      | UTF-8 bytes | Action                                         |
| ----------- | ----------- | ----------- | ---------------------------------------------- |
| `À` U+00C0  | `à` U+00E0  | 2 → 2       | `0xf3` replaces the last byte.                 |
| `İ` U+0130  | `i` U+0069  | 2 → 1       | `0xf6` replaces two trailing bytes with one.   |
| `Ⱥ` U+023A  | `ⱥ` U+2C65  | 2 → 3       | `0xf9` uses remap record 0.                    |
| `Σ` U+03A3  | `σ` U+03C3  | 2 → 2       | `0xf4` replaces the last two bytes.            |
| `ẞ` U+1E9E  | `ß` U+00DF  | 3 → 2       | `0xf8` replaces three trailing bytes with two. |
| `K` U+212A  | `k` U+006B  | 3 → 1       | `0xf7` replaces three trailing bytes with one. |
| `𐐀` U+10400 | `𐐨` U+10428 | 4 → 4       | `0xf3` replaces the last byte.                 |
| `க` U+0B95  | `க` U+0B95  | 3 → 3       | The interpreter copies the scalar.             |

The four root rows at offsets `0`, `0x200`, `0x400`, and `0x600` track successive unchanged ASCII bytes. An unchanged fourth byte triggers `0xfd`, which returns control to the ASCII loop. Their transitions for all high-bit bytes are identical. Every mapped scalar restarts at the root after its edit, and every unchanged non-ASCII scalar returns to row zero. The generic interpreter includes handlers outside this table's reachable case-conversion actions, including a look-ahead at `0x100f1a10` for halfwidth Japanese voicing marks. The lowercase table never selects its `0xfc` action on valid input.

In this decoder `ΟΣ` becomes `οσ` and `ΟΣΑ` becomes `οσα`. The table also maps both `I` and `İ` to `i`. A separately encoded U+0307 combining dot survives, so `I` plus U+0307 produces `i` plus U+0307.

## Reproduce locally

The [native analysis setup](README.md#reproduce-locally) supplies the optional disassembler. The probe needs the matching local DLL and repository dependencies. It checks the DLL hash, reads the tables as data, and writes its report to standard output. Which byte strings reach the routine through real typing events remains unmeasured.

```powershell
New-Item -ItemType Directory -Force research/local | Out-Null
bun research/native/probe-case.mts > research/local/non-ascii-case.json
bun run research:native words 0x101fea8c 12
bun run research:native words 0x101feaec 12
bun run research:native words 0x100f1e34 10
bun run research:native disasm 0x100f1790 483
bun run research:native disasm 0x100f1980 139
bun run research:native disasm 0x100f1a90 932
bun run research:native disasm 0x100f1fc0 247
bun run research:native disasm 0x100e8a20 784
```
