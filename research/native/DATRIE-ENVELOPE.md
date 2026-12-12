# Native DATrie file acceptance

These findings follow the pinned x86 plugin in the [native evidence](README.md). They distinguish the wrapper's selector-zero format from a serialized backend with no records.

## Header and consumed size

`0x100d8320` writes the leading word `1` from `0x101c39b4`, the eight-byte timestamp, and selector `1` before calling the backend serializer. This path also writes selector `1` when the initialized backend has no entries. It returns failure when there is no backend object.

`0x100d8760` reads the timestamp at file offsets `+4` and `+8` after confirming that 12 bytes are available. At `0x100d8815` it requires at least 16 bytes and reads the selector at `+0x0c`. This loader never reads the leading word at `+0`. Selector zero branches to a new empty backend at `0x100d8871` and ignores bytes following the header, fitting the mapped zero-filled placeholder used on first access. With selector one the wrapper slices the mapped range after byte 16 and rejects the file unless the backend consumes that entire slice (`0x100d88e9`–`0x100d8933`). Other selectors fail at `0x100d88e4`–`0x100d88e7`.

The backend at `0x100dc760` consumes its `DICTION` marker and fingerprint, then sums the extents returned by the three component readers. It checks the outer fingerprint and calls the cross-component checker at `0x100dca31` before installing the parsed components. The public plugin loader at `0x100d79c0` keeps a previous backend on parse failure or invokes the empty initializer if it had none. On successful parse it installs the stored timestamp, replacing a zero value with the current time at `0x100d7a3e`–`0x100d7a54`.

## Empty initialized backend

The selector-zero call uses the same empty constructor as first-use reset. `0x100da890` constructs the backend and calls `0x100dc180`, which sets the following component state. The component frame, tag and fingerprint still apply when this state is saved with selector one.

| Component         | Initialized state                                                                                                                                                                                                                                      | Evidence                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| Packed records    | The 16-byte header is zero except for serialized byte capacity `8` at `+8`. The eight-byte body is zero.                                                                                                                                               | `0x100e3430`, `0x100e34b7`, `0x100e3535`, `0x100e3577` |
| Record index      | The eight-byte header is zero except for slot count `2` at `+4`. Its two body words are `2` and `0`.                                                                                                                                                   | `0x100dc194`–`0x100dc1cb`                              |
| Double-array trie | The `0x218`-byte header begins zeroed. It stores wildcard byte `0x2a` at `+4`, key count zero at `+8`, cell count `256` at `+0x0c`, and alphabet size `49` at `+0x10`. The two tables hold byte-by-ordinal at `+0x14` and ordinal-by-byte at `+0x114`. | `0x100e0b4d`–`0x100e0c54`                              |

The two empty-backend callers pass the same 48-byte ASCII alphabet from `0x101d3624`. It consists of lowercase letters, digits and the punctuation represented by bytes `27 2c 2d 2e 2f 3b 3d 5b 5c 5d 60 7c` in ascending order. The initializer installs terminal byte zero as ordinal zero and sorts the other entries by unsigned byte, leaving the unused table entries zero and excluding the wildcard `*`. The alphabet applies to source keys. Insertion checks each nonzero source byte's ordinal through `0x100dcd08` → `0x100e14b0`. Tamil targets are stored in the packed records and do not pass through that key-alphabet check. An existing loaded trie takes its alphabet from the file header, so a test with a different source alphabet can still exercise the general container format.

`0x100e2b40` initializes the 256 trie cells. Each cell consists of two signed little-endian words. The initializer unlinks cell 1 from the free chain, setting it to `[1, 1]`. Cell 0 is `[-255, -2]`, cell 2 is `[0, -3]`, and cell 255 is `[-254, 0]`. Other free cells store negated previous and next indexes. The serialized file with these three initialized components is 2,704 bytes. The size follows the writers' measured extents, including the eight-byte slack in the empty packed-record body.

## Reproduce locally

```powershell
bun run research:native words 0x101c39b4 1
bun run research:native disasm 0x100d8320 118
bun run research:native disasm 0x100d8760 660
bun run research:native disasm 0x100d79c0 160
bun run research:native disasm 0x100da890 160
bun run research:native disasm 0x100dc180 111
bun run research:native disasm 0x100e3430 410
bun run research:native disasm 0x100e0b10 326
bun run research:native disasm 0x100e2b40 104
bun run research:native disasm 0x100e14b0 88
bun test tests/unit/user-datrie-empty.test.ts
```

The [empty-backend fixture](user-datrie-empty.ts) independently constructs these initialized fields. Native loading of a synthetic file and byte matching against a native-written file remain unmeasured.
