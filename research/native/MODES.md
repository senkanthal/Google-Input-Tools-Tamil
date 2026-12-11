# Native decoding modes

These findings use the [native decoder DLL identified by SHA-256](README.md). Addresses are preferred-image virtual addresses. The DLL and configuration were read as data.

## Configuration and creation

The Tamil pack's `configure.bin` decodes to `LanguagePackDescription` with `decoderInfo.decoderId` set to `ta-t-m0-ime` and `decoderInfo.decodingMethod` set to `[0, 3, 1]`. The recovered descriptor defines `DecoderInfo.decoding_method` as repeated `uint32`, field 3. It declares no enum for this field.

| Address                                              | Evidence                                                                                                                                                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x100a2e26`–`0x100a2fb3`                            | The loader references `configure.bin`, reads its contents and passes the bytes to the Protobuf parser. The caller at `0x1000167b` supplies an object with the RTTI-identified `LanguagePackDescription` vtable.                  |
| `0x100a1f94`, `0x100a21a6`                           | The `DecoderInfo` parser sends field 3 to the packed and unpacked append routines with the repeated field at object offset `+0x2c`. Appends at `0x100a2d18` and `0x100a29f3` store at the current index and increment the count. |
| `0x100a5061`–`0x100a507d`, `0x100a513c`–`0x100a5140` | `ImeImpl` initialization takes the array pointer from `DecoderInfo+0x2c` and count from `+0x30`. It indexes from zero in configuration order.                                                                                    |
| `0x100a5280`                                         | The four relocated jump-table entries select the decoder pointer slots in the table below. Three branches call the factory's virtual slot `+4`, with modes 1 and 2 sharing a branch.                                             |
| `0x1000bf70` → `0x1000c150`                          | The factory walks its registered creators. Each creator's virtual slot `+4` compares the supplied mode for equality. On success the factory calls that creator's slot `+8` and returns its result.                               |

| Value | Creator class from RTTI       | Equality predicate | Constructor target called by creator | IME pointer slot          |
| ----: | ----------------------------- | ------------------ | ------------------------------------ | ------------------------- |
|     0 | `CanonicalDecoderCreator`     | `0x1000d000`       | `0x10021070` (`CanonicalDecoder`)    | `+0x10`, via `0x100a50eb` |
|     1 | `StatisticalMLDecoderCreator` | `0x1000cab0`       | `0x10020db0` (`MLDecoder`)           | `+0x0c`, via `0x100a5084` |
|     2 | `StatisticalRBDecoderCreator` | `0x1000cd40`       | `0x10016e50` (`RBDecoder`)           | `+0x0c`, via `0x100a5084` |
|     3 | `CompletionDecoderCreator`    | `0x1000d0d0`       | `0x1001e750` (`CompletionDecoder`)   | `+0x14`, via `0x100a50bb` |

The factory registers creators in the order 1, 3, 2, 0 at `0x1000c01c`, `0x1000c03d`, `0x1000c06a` and `0x1000c08b`. The Tamil configuration requests initialization of canonical, completion and statistical ML, in that order. If the list contains both statistical methods, the later iteration assigns its factory result to the shared statistical slot, replacing the earlier pointer. Initialization writes the factory results even when they are null.

## Dispatch on input

`0x100a9240` selects one decoder pointer from IME state and passes it to `0x100a9680`. For a nonempty composition with a non-null pointer, `0x100a9744` issues one virtual decode call through slot `+4`.

| Condition in dispatch order                                                                                 | Selected pointer                                    | Provenance                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| IME byte `+0x37` is set at the test at `0x100a92a4`.                                                        | Completion at `+0x14`.                              | The input handler recognizes `ipc.proto.KeyEvent.keycode == 0xffff` at `0x100a7406`. Its handler `0x100a9000` takes `KeyEvent.text`, starts completion state at `0x100a9080`, inserts the text and dispatches at `0x100a90b8`. The upstream Windows IPC header names this keycode [`VKEY_SOFT_KEYBOARD`](https://github.com/google/google-input-tools/blob/fc9f11d80d957560f7accf85a5fc27dd23625f70/client/ipc/keyboard_codes_win.h#L192). |
| Otherwise, bit 0 of the word reached through IME `+0x98`, then `+0x04`, is set at the test at `0x100a92dd`. | Canonical at `+0x10`.                               | The `canonical_command` handler identifies the command at `0x100a79e8` and can invoke `0x100a7b70` at `0x100a7a00`. The latter toggles the same bit at `0x100a7c07` or `0x100a7c0f`.                                                                                                                                                                                                                                                       |
| Both tests are false.                                                                                       | Statistical at `+0x0c`, configured as ML for Tamil. | The dispatch selects this pointer at `0x100a9307`.                                                                                                                                                                                                                                                                                                                                                                                         |

For an ordinary event with completion state active and a translated byte of at least `0x20`, the handler calls `0x100ab150` at `0x100a7437` before normal key handling. That routine clears the completion byte at `0x100ab231`. The canonical command also clears it at `0x100a7be4`.

In the initialization path that uses `0x100a5000`, the mode-bit vector is constructed from a zero word at `0x100b01f1`–`0x100b01fd`. The enclosing object is installed at IME offset `+0x98` at `0x100a51f5`.

See [candidate presentation](PRESENTATION.md) for the processing after the virtual decode call. Runtime activation and output parity remain unverified.

## Reproduce locally

The [native analysis setup](README.md#reproduce-locally) explains the optional instruction decoder. Keep any saved command output under `research/local/modes/`.

```powershell
bun scripts/cli.mts model show configure
bun scripts/cli.mts protobuf recover
bun research/native/trace.mts xref configure.bin
bun research/native/trace.mts xref canonical_command
bun research/native/trace.mts rtti Decoder
bun research/native/trace.mts rtti ImeImpl
bun research/native/trace.mts rtti 'KeyEvent@proto'
bun research/native/trace.mts disasm 0x100a1ec0 812
bun research/native/trace.mts disasm 0x100a2980 130
bun research/native/trace.mts disasm 0x100a2d0e 30
bun research/native/trace.mts disasm 0x100a5000 510
bun research/native/trace.mts disasm 0x1000bfa0 260
bun research/native/trace.mts disasm 0x1000c150 185
bun research/native/trace.mts disasm 0x1000cab0 17
bun research/native/trace.mts disasm 0x1000cd40 17
bun research/native/trace.mts disasm 0x1000d000 16
bun research/native/trace.mts disasm 0x1000d0d0 16
bun research/native/trace.mts words 0x100a5280 4
bun research/native/trace.mts disasm 0x100a73a0 196
bun research/native/trace.mts disasm 0x100a9000 246
bun research/native/trace.mts disasm 0x100a7b70 240
bun research/native/trace.mts disasm 0x100a9240 235
bun research/native/trace.mts disasm 0x100a9680 210
bun research/native/trace.mts disasm 0x100b01c0 138
bun research/native/trace.mts words 0x100c84d0 9
bun research/native/trace.mts disasm 0x100c8155 25
bun research/native/trace.mts disasm 0x100c828b 109
```
