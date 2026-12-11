# Native Tamil scheme discovery and default

The [pinned native plugin](README.md) discovers schemes under the language pack's `Schemes` directory. It keeps a saved scheme if the key still identifies a successfully loaded row. Otherwise it selects the first successful row when there is one. `ITRANS_ta.scm` is the only `.scm` in the supplied Tamil pack and is declared in its manifest. With that layout and a successful load, the fallback therefore selects the row labeled `ITRANS`. The installed directory contents and live settings were not observed. [Tamil pack and loader](PACK-SCHEME.md)

## From the pack directory to a registered scheme

- `0x10001300` enumerates the subkeys of `HKEY_LOCAL_MACHINE\Software\Google\Google Input Tools\Packs` using `RegEnumKeyW` at `0x1000145c`. The paths to the constructor at `0x100018a8` and `0x10001df8` each check for `configure.bin` through `0x100a2df0`. The first path resolves the component path from the parsed pack description at `0x100016cc`. The second resolves the supplied component path at `0x10001c67`. Both call `0x100b9bb0`, which combines the component path with the data root resolved through `0x100b99b0` and `0x1010a830`. The root lookup at `0x1010a430` opens `HKEY_LOCAL_MACHINE\Software\Google\Google Input Tools` through `0x1000b7f0` and queries `DataPath` through `0x1000b6a0`. The path combination calls `PathCombineW` at `0x1010a3ce`.
- Both constructor paths append the UTF-16 `Schemes` component at `0x100017a4` and `0x10001d51`. The `T13nImeComponent` constructor copies the resulting UTF-8 path to `+0x110` at `0x100abb70`. On activation, `0x100a6df1` reaches the scheme setup path, which passes that member to the discovery wrapper at `0x100ae2e8`.
- Discovery calls the walker at `0x1010a9c0` with the callback `0x100a2db0`. The walker uses `FindFirstFileW` at `0x1010aa9a` and `FindNextFileW` at `0x1010abed`. It appends accepted paths as it goes and recurses into subdirectories at `0x1010acc1`, skipping `.` and `..`. The callback uses `PathFindExtensionW` at `0x100a2dbd` and checks the result against the wide string `.scm` at `0x101c4570`. The comparison at `0x10111beb` has an ASCII case-insensitive path, so `.SCM` also matches. The discovery wrapper copies paths in walker order. There is no additional sort between enumeration and registration in this path.
- `0x100ae342` hands the discovered paths to `0x100a5890`. The latter converts each path to UTF-8 and invokes DataManager slot `+0x1c` at `0x100a5a16`, which reaches loader `0x10030880` through `0x1000dc80`. Failed loads skip insertion into the scheme vector. For each success, `0x100a5a58` constructs a row of two strings and `0x100a5a6c` appends it to the `ImeImpl` vector at `+0x68`. Each row occupies `0x38` bytes.

The row's first string is the internal key. `0x10030c00` concatenates `t13n.model.canonical_scheme.` with the full enumerated path, and `0x1003090a` places the result in the loader output at `+0x10`. The second string is the display label at row `+0x1c`. `0x1004ca06` copies the parsed `Name` value to loader output `+0x2c`, and `0x100a64e9` copies the second row string to the menu item. The pack file supplies `Name: ITRANS`. [Parser and lookup](CANONICAL.md)

## How the active key is chosen and used

| Site                                     | Behavior                                                                                                                                                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x100a3d90`, `0x100b28f0`               | The component reads string settings selector `2`. The table at `0x101c3e94` has 12-byte entries. Its third entry at `0x101c3eac` points to `CurrentScheme`. The getter copies the in-memory string at settings `+0x30 + 28 × selector`.                                                      |
| `0x100a60c6`, `0x100a650c`, `0x100a6520` | With at least one successful row, the command setup reads `CurrentScheme`. `0x100a7d30` scans the vector and tests its first strings for exact byte and length equality. A matching saved key is preserved.                                                                                  |
| `0x100a6531`, `0x100a6557`, `0x100a6586` | On a missing or unrecognized key, setup copies the first row's key into the in-memory `CurrentScheme` slot at `+0x68` of the settings object, then submits that value through `0x100d7070`. An empty vector skips this fallback.                                                             |
| `0x100b2920`, `0x100d7070`, `0x100d6d1a` | The general setter also updates the in-memory slot and submits a namespaced key with an `ipc.proto.Variable` of type 4 (string). Message `0x180` is `SETTINGS_SET_VALUES` in the plugin's message table. The Windows host stores the setting in the [per-user registry](SCHEME-SETTINGS.md). |
| `0x100a962d`–`0x100a963f`, `0x10021306`  | Canonical input construction copies `CurrentScheme` into input offset `+0x14`. The Canonical decoder checks that key against the registered schemes for its decoder ID before mapping text.                                                                                                  |

## Reproduce locally

Use the [static analysis setup](README.md#reproduce-locally). The commands below inspect image data and disassemble instructions.

```powershell
bun run research:native xref-utf16 Schemes
bun run research:native xref-utf16 Packs
bun run research:native xref-utf16 'Software\Google\Google Input Tools'
bun run research:native xref-utf16 DataPath
bun run research:native xref-utf16 .scm
bun run research:native xref configure.bin
bun run research:native imports Find
bun run research:native imports Path
bun run research:native imports Reg
bun run research:native disasm 0x10001300 581
bun run research:native disasm 0x10001660 600
bun run research:native disasm 0x10001ad0 840
bun run research:native disasm 0x100abb5a 32
bun run research:native disasm 0x100b9bb0 175
bun run research:native disasm 0x1010a370 182
bun run research:native disasm 0x1010a430 470
bun run research:native disasm 0x1010a9c0 795
bun run research:native disasm 0x100a2db0 48
bun run research:native disasm 0x10111beb 140
bun run research:native disasm 0x100ae2a0 214
bun run research:native disasm 0x100a33c0 307
bun run research:native disasm 0x100a5890 755
bun run research:native disasm 0x10030880 760
bun run research:native disasm 0x10030c00 30
bun run research:native disasm 0x1004c900 364
bun run research:native xref CurrentScheme
bun run research:native words 0x101c3e94 9
bun run research:native disasm 0x100a3d90 29
bun run research:native disasm 0x100a64fe 220
bun run research:native disasm 0x100a7d30 114
bun run research:native disasm 0x100b28f0 240
bun run research:native disasm 0x100d7070 325
bun run research:native disasm 0x100d6ce0 100
bun run research:native xref SETTINGS_SET_VALUES
bun run research:native words 0x101c3c08 2
bun run research:native disasm 0x100a95e0 157
```
