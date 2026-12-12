# Native user dictionary persistence

This trace follows the same PE32 plugin and Tamil configuration as [user dictionary learning and precedence](HISTORY.md). The supplied assets contain no populated `user_dictionary.bin`. The lifecycle below comes from the configuration and native code.

## Where the file lives

The Tamil configuration names `user_dictionary.bin` under path option 1 (`USER_DATA_PATH`). `0x100a3000` selects the per-user path helper `0x100b9c90` for that option and joins the result to the configured filename with `PathCombineA` at `0x1000bd78`.

The per-user helper calls `0x100b9ab0 → 0x1010a650`, which calls `SHGetFolderPathW` with folder ID `0x1a` (`CSIDL_APPDATA`, roaming application data) at `0x1010a6bf` and appends the literal `Google\Google Input Tools` at `0x101c6bd4`. `0x100b9c90` appends a separator and the component string supplied by the caller. The IME constructor copies this string from `ImeComponentInfo` at `+8` into component offset `+0xd8` (`0x100abb07`–`0x100abb3b`). The `ImeComponentInfo` parser assigns field 1 to `+8` at `0x100a0a83`–`0x100a0ac9`. With the supplied Tamil configuration, the resulting path under a successful shell lookup is `%APPDATA%\Google\Google Input Tools\com.google.input_tools.t13n.ime.tamil\user_dictionary.bin`. Setup at `0x100ad322`–`0x100ad3fd` checks for the component data directory and calls the directory creation helper when it is missing.

## Save and reload

1. On a successful learning update, `0x100d7e20` sets the dictionary object's 64-bit timestamp at offsets `+8` and `+0x0c` using `0x101105bc` (`GetSystemTimeAsFileTime` converted to Unix seconds). The update changes the in-memory DATrie and takes no file write branch. The record's high-bit `is_modified` flag travels with the entry and affects record ordering.
2. The `T13nImeComponent::ImeImpl` deleting destructor is vtable slot `+4` at `0x100a4bb0`. It calls `0x100a4d10`. Context removal reaches this slot at `0x100adf34`, and a path for a temporary `ImeImpl` calls it at `0x100ae050`. The destructor retrieves the configured user dictionary from `DataManager` at `0x100a4d80`. If it gets an object, it resolves the data-file path, appends `.001`, opens a binary write stream (`wb`), and calls `UserDictionary` slot `+0x44` at `0x100a4e1d`. There is no test of the timestamp, record flags, or learning setting in the examined save branch. A false serializer result leads to `DeleteFileW` through `0x100a4cb0`. Stream destruction at `0x100d90f0` flushes and closes the stream.
3. On component setup, `0x100ad473`–`0x100ad4e5` finds the configured user-dictionary entry and calls `0x100acc60` with the resolved base path before registering that path at `0x100ad540`. If `GetFileAttributesW` sees the base file, the helper calls `ReplaceFileW(base, base + '.001', base + '.backup', 2, NULL, NULL)`. On failure with error `0x499`, it attempts `MoveFileW(base + '.backup', base)`. Failure of the initial base-file attribute check skips these replacement calls. The trace did not establish recovery for every interruption or concurrent-writer case.
4. The `DataManager` accessor at `0x1000fc50` looks up the configured model path and caches a successfully created dictionary by path through `0x10011c80`. On a cache miss the constructor at `0x10012090` obtains a `FileMMap` and invokes `UserDictionary` load slot `+0x48` at `0x1001215f`. The normal callback supplies access mode 1, creation enabled, and initial size `0x100000`. If the configured file is missing, `0x100d75c0` can create and size it via `0x100d7470` before mapping it. An empty path or failure to create/map the file can leave the accessor without an object. With a mapped file, a failed dictionary parse takes the empty DATrie path when the object has no backend yet. The same loader keeps the current backend on a parse failure when one is already present (`0x100d79f5`–`0x100d7a14`).

On first setup with an absent base, step 3 skips replacement before registration. First model access can then create the base in step 4. Successful creation in the normal access mode reaches the mapped-buffer zeroing at `0x1001211f`, giving the loader the selector-0 case. A later teardown can write `.001` beside that base, and the next component setup can promote the staged file. This order follows the static call paths. Actual filesystem timing was unobserved. The DLL's `UserDictionary` destructor at `0x100d7850` releases the in-memory backend. The `.001` write belongs to the separate `ImeImpl` lifecycle.

## Binary file and text exchange

The serializer at `0x100d8320` writes the following envelope through the binary stream before emitting the three DATrie components. Multi-byte values are little-endian on this PE32 build.

| File offset | Written value                                                                         |
| ----------- | ------------------------------------------------------------------------------------- |
| `0x00`      | 32-bit constant `1`                                                                   |
| `0x04`      | 64-bit timestamp from the dictionary object                                           |
| `0x0c`      | 32-bit backend selector `1`                                                           |
| `0x10`      | Eight bytes corresponding to `DICTION` and a terminating zero                         |
| `0x18`      | Eight-byte integrity value computed by `0x100ddb80` from the three components         |
| `0x20`      | Consecutive component records emitted by `0x100e3610`, `0x100e4410`, and `0x100e1510` |

The loader at `0x100d8760` requires a 16-byte wrapper and dispatches on the selector at `+0x0c`. It reads the timestamp at `+4` and ignores the writer's leading word. Selector 0 creates an empty DATrie and ignores the remaining bytes. Selector 1 calls the DATrie parser at `0x100dc760` and requires that it consume the entire remainder (`0x100d88e9`–`0x100d8935`). Other selectors fail. The DATrie parser checks `DICTION` and its terminating zero, parses the three components, and compares the recomputed integrity value at `0x100dc9e1`–`0x100dc9f3` before the structural check at `0x100dca31`. The [DATrie format trace](DATRIE-FORMAT.md) covers the component layouts and synthetic round trips.

### Fingerprints

`0x100e3a50`, `0x100e44b0`, and `0x100e2df0` hash each component's header and body, excluding its magic and stored fingerprint. The factory at `0x100ed8d0` reads the 64-bit constant `0xab0547580daac74e` and width `64` at `0x101bc0a8`. It builds the lookup table from that constant with right shifts and conditional XOR at `0x100ed9a6`–`0x100eda6c`. The 64-bit implementation starts the remainder at the same constant (`0x100edd32`–`0x100edd51`, initializer at `0x100ee0a0`). The bytewise path at `0x100f0670`–`0x100f0691` shifts the remainder right by eight and XORs the table entry indexed by the incoming byte XOR the prior remainder's low byte. It writes the resulting remainder directly. The native bulk loop folds four bytes per iteration with four tables for the same recurrence.

`0x100ddb80` initializes a new remainder and feeds it the three component fingerprints as eight-byte little-endian values in component order. The timestamp is outside these fingerprints. The [research file codec](user-datrie-envelope.ts) reads both selectors and emits the selector-1 format with leading word `1`. Its tests verify placeholder padding, exact selector-1 consumption, byte-for-byte re-encoding, and fingerprint mismatch handling.

The explicit `export_user_dictionary` menu command reaches `0x100b5260` through `UserDictionaryManager` at `0x100a4a10`. It enumerates the dictionary through slot `+0x30` into `UserDictionaryEntryProto` objects, then prints `source`, `target`, and decimal `count` separated by tabs and ended by `\r\n` for each row (`0x100b5340`–`0x100b5363`, format literal `0x101d03b0`). The `is_modified` field is absent from those rows. The corresponding import at `0x100b5030` reads lines, uses the parser `0x100b4ed0` to locate two tabs and parse a base-10 count, and passes accepted entries to the same update slot `+0x24` used for learning. The protobuf class supplies the in-memory entry representation for this text exchange. The persisted native model uses the DATrie envelope above.

## Reproduce locally

Use the [native analysis setup](README.md#reproduce-locally) and keep any redirected output under `research/local/history/`.

```powershell
bun run cli model show configure
bun run research:native schema ime/goopy/components/t13n_ime/proto/language_pack.proto ImeComponentInfo
bun run research:native rtti ImeImpl
bun run research:native rtti UserDictionary
bun run research:native rtti DATrieBasedDictionary
bun run research:native xref .001
bun run research:native xref .backup
bun run research:native xref-utf16 'Google\Google Input Tools'
bun run research:native imports SHGetFolderPathW
bun run research:native imports ReplaceFileW
bun run research:native disasm 0x100a3000 278
bun run research:native disasm 0x100b9c90 224
bun run research:native disasm 0x1010a650 450
bun run research:native disasm 0x100a4d10 343
bun run research:native disasm 0x100acc60 780
bun run research:native disasm 0x100ad440 275
bun run research:native disasm 0x10012090 270
bun run research:native disasm 0x100d75c0 374
bun run research:native disasm 0x100d79c0 162
bun run research:native disasm 0x100d8320 118
bun run research:native disasm 0x100d8760 660
bun run research:native disasm 0x100dc760 846
bun run research:native disasm 0x100dd500 146
bun run research:native disasm 0x100ddb80 275
bun run research:native words 0x101bc0a8 5
bun run research:native disasm 0x100ed9a6 198
bun run research:native disasm 0x100edd23 49
bun run research:native words 0x101d5238 3
bun run research:native disasm 0x100f0670 49
bun test tests/unit/user-datrie-envelope.test.ts
bun run research:native words 0x101d03b0 3
bun run research:native disasm 0x100b5260 335
bun run research:native disasm 0x100b4ed0 315
```
