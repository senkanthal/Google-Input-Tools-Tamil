# Native Canonical decoder

The addresses below refer to the [native decoder DLL](README.md) at its preferred image base. The trace uses static inspection of the DLL and the packaged data files.

## Scheme selection and loading

The [Canonical dispatch](MODES.md#dispatch-on-input) reaches the decoder's slot `+4` at `0x1003b6d0`. That shared entry walks 40-byte input tokens and invokes the Canonical slot `+8` at `0x10021190` for tokens whose byte at `+0x1c` is zero.

- The Canonical creator at `0x1000cf30` supplies the address of the DataManager member at `+0x298` to the constructor. The constructor stores it at CanonicalDecoder `+0x2c`. It also stores the decoder ID string at `+4`, the target alphabet pointer at `+0x20` and the word dictionary pointer at `+0x24`. The target alphabet and word dictionary come from the loads at `0x1000cfbc` and `0x1000cfb3`.
- The guard at `0x10021224` requires a nonempty scheme identifier string at input-container offset `+0x14`. At `0x10021306`, `0x10030bb0` uses the decoder ID to look up an outer entry in the DataManager scheme member. It then looks up the input's scheme identifier in that entry's nested map. Both lookups use `0x10011080` with exact string bytes and length. A missing key bypasses the builder and follows the unsupported-scheme log path.
- DataManager slot `+0x1c` at `0x1000dc80` passes the same DataManager member to `0x10030880`. This routine builds a string using the `t13n.model.canonical_scheme.` prefix reference at `0x10030c03`, opens the supplied path and calls `0x1004c900`. On success it updates the maps searched by the guard and the builder through the paths at `0x10030b25` and `0x10030b41`–`0x10030b65`.
- The load calls `0x100501e0` to parse the file. It reads the version and name headers through `0x10050880` and `0x100509f0`. Those routines compare the initial words case-insensitively, seek a colon and trim the values. The version check compares with `1.0`. The parser recognizes `using classes` and named `class` blocks. On the successful path `0x1004ccc0` iterates the compiled mappings and calls `0x1004c350` to insert source bytes and output strings into the trie.

The packaged `schemes/ITRANS_ta.scm` starts with `Version: 1.0`, `Name: ITRANS` and `using classes` after the UTF-8 BOM. These headers and declarations correspond to the parser vocabulary. See [pack and scheme evidence](PACK-SCHEME.md) for the asset and its loading path.

The parser initializes the class delimiters `{` and `}` and the substitution marker `*` at `0x1005017b`–`0x100501a3`. It parses two-column mapping rules through `0x10051190` and expands class rules through `0x100513a0`. The expander splits the source into the prefix, class name and suffix. It looks up the class at `0x100516a3` and splits the target around `*` at `0x1005163d`. For each source/target pair in the class, it builds a trie key by inserting the entry's source between the rule's source prefix and suffix. It builds the corresponding output by inserting the entry's target between the rule's two target pieces. The concatenations are at `0x10051763`–`0x100517df`. Thus a schematic rule `{class}v *x` with class entry `s → t` compiles to `sv → tx`. The Tamil file uses this syntax for consonant-plus-vowel rules.

## Text construction

`0x100214d0` receives the indexed token from the caller at `0x100213a0`. It scans that token's raw string by byte position and looks up the scheme identifier in the compiled trie map at DataManager scheme-member offset `+0x2c`. It has no source-alphabet conversion or case folding in this loop.

| Address                                              | Behavior                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x100215d4`–`0x10021617`                            | Find the selected scheme's trie and check its edge for the byte at the current position. An absent trie, null trie pointer or absent first edge leads to a one-byte advance with no append.                                                    |
| `0x10021661`–`0x10021678`, `0x1004c440`–`0x1004c4ad` | If the first edge exists, follow it and recursively follow subsequent matching bytes. When the next edge is absent, copy the payload of the current node or return an empty string when its payload length is zero. Count the edges traversed. |
| `0x10021694`–`0x100216c3`                            | Append the returned bytes and advance by the number of edges traversed. Repeat up to the input string's byte length.                                                                                                                           |

This is a greedy walk to the deepest reachable node from each position. If that node has no payload, the builder still consumes those bytes. For example, with hypothetical keys `a` and `abc`, the initial walk on `abx` consumes `ab` from an intermediate node with no payload, then independently processes `x`.

An empty builder result bypasses candidate construction. A nonempty result becomes a score-`1.0` candidate at `0x100213be`–`0x100213d2`. A positive allowance at `0x10021425` permits a call to the shared dictionary completion routine at `0x10021435`. The call through Canonical slot `+0x0c` at `0x10021447` merges the batch and the caller applies the result limit.

## Target-alphabet rewrites

The shared merge at `0x1003ac00` uses the target alphabet pointer at decoder offset `+0x20`. At `0x1003ad27` it calls `0x1002bd50`, which selects the alphabet's rewrite collection at `+0x1bc`. The alphabet initialization loop at `0x1002b9d1`–`0x1002b9ed` populates this collection from Protobuf field 6, `canonical_patterns`. The parser at `0x10047c9a` appends that field at message offset `+0x70` through `0x10049440`, whose vtable identifies `Alphabet_CanonicalPattern`.

`0x100497b0` copies the incoming candidate and applies the compiled rewrite records in order, calling the RE2 global-replacement routine `0x100ea7a0` for each. The merge compares the rewritten bytes and length with earlier outputs and stores the rewritten string for an appended candidate. The Tamil target alphabet has three canonical patterns.

| Input code points | Replacement |
| ----------------- | ----------- |
| U+0BC6 U+0BBE     | U+0BCA      |
| U+0BC7 U+0BBE     | U+0BCB      |
| U+0BC6 U+0BD7     | U+0BCC      |

The source alphabet has no canonical patterns. Both alphabets have empty `normalization_rules` lists. These three replacements act on candidate text after trie mapping. The target alphabet's validator and special static mapping are separate fields whose uses in the ML path are described in [segment search](SEGMENT-SEARCH.md).

## Reproduce locally

Use the [native analysis setup](README.md#reproduce-locally) for the instruction decoder and keep saved outputs in `research/local/canonical/`.

```powershell
bun run research:native rtti CanonicalDecoder
bun run research:native rtti DataManager
bun run research:native xref canonical_scheme
bun run research:native disasm 0x1000cf30 172
bun run research:native disasm 0x10021070 137
bun run research:native disasm 0x10021190 832
bun run research:native disasm 0x100214d0 563
bun run research:native disasm 0x10030bb0 68
bun run research:native disasm 0x1000dc80 28
bun run research:native disasm 0x10030880 780
bun run research:native disasm 0x1004c900 364
bun run research:native disasm 0x100501e0 1664
bun run research:native disasm 0x10050150 135
bun run research:native disasm 0x10050880 368
bun run research:native disasm 0x100509f0 308
bun run research:native disasm 0x10051190 525
bun run research:native disasm 0x100513a0 1525
bun run research:native words 0x101c50bc 1
bun run research:native words 0x101c510c 1
bun run research:native words 0x101c515c 1
bun run research:native words 0x101ca558 24
bun run research:native disasm 0x1004ccc0 51
bun run research:native disasm 0x1004c350 222
bun run research:native disasm 0x1004c440 110
bun run research:native disasm 0x1004c520 194
bun run research:native disasm 0x1003ac00 896
bun run research:native disasm 0x1002bd50 27
bun run research:native disasm 0x1002b9c2 98
bun run research:native disasm 0x10047c71 92
bun run research:native disasm 0x10049440 93
bun run research:native disasm 0x100497b0 94
bun run research:native disasm 0x100ea7a0 465
bun run cli model show configure --json
bun run cli model show source_alphabet --json
bun run cli model show target_alphabet --json
bun run cli inspect GoogleInputTamil/schemes/ITRANS_ta.scm --limit 41
```
