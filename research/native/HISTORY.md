# Native user history and candidate precedence

This trace uses the PE32 plugin with SHA-256 `fbbbe82cec3490e41e5b2024dddede0fc5ea8272c0c195378149385448d3ae83`. Addresses are preferred-image virtual addresses. All findings come from static reading of the DLL and its Tamil configuration.

## Which history models are active

The supplied Tamil configuration declares `t13n.model.custom_token_dictionary` at `macros.bin` and `t13n.model.user_dictionary` at `user_dictionary.bin`, both with path option 1. The recovered `DecoderInfo.ModelInfo.DataFilePathOption` enum names this `USER_DATA_PATH`. The originals inventory contains neither user file. The configuration contains no declaration for `t13n.model.user_cache`. The DLL has a `UserCache` class and an optional accessor for it.

The native `DataManager` vtable at `0x101c8008` resolves the three models through slots `+0x0c` (custom tokens, `0x1000fa70`), `+0x10` (cache, `0x1000fb60`) and `+0x14` (user dictionary, `0x1000fc50`). The ML creator uses all three slots at `0x1000cb23`–`0x1000cb42`. Its constructor passes the objects to the shared decoder, which stores them at `+0x28`, `+0x3c` and `+0x40` respectively.

The IME initializes request bytes `+0x30` through `+0x32` to zero at `0x100a9293` and `0x100a9298`. On the ordinary statistical path it sets `+0x30` to 1 and sets `+0x32` from the user-dictionary setting at object offset `+0x2c`. Byte `+0x31` stays zero in this path. The setting is named `T13nUserDictionaryEnabled` in the table. The `enable_user_dictionary` menu action reads the current value, inverts its truth value and calls the settings setter with index 7. The default word in the settings table is 1, but a persisted setting can differ.

## When learning changes the list

The shared statistical assembly at `0x1001d2e0` clears the previous result vector and runs these stages in order when their flags and model pointers permit:

| Site                      | Stage                                              | Candidate behavior                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x1001d3c1`–`0x1001d3d2` | Custom tokens, request byte `+0x30`                | `0x1003b520` calls the `CustomTokenDictionary` exact lookup at virtual slot `+8`. Its `0x10031e80` compares the full input key and returns the matching expansions. The caller appends them in returned order with initial score 1.0 and provenance tag 2.                                                                          |
| `0x1001d430`–`0x1001d43c` | Optional cache, request byte `+0x31`               | `0x1001de20` calls `UserCache` virtual slot `+8`. The cache lookup prepares the key and finds its mapped string, returning an empty string on miss. An available nonempty hit becomes a candidate with initial score 1.0 and tag 3, merged before the user dictionary. The traced Tamil IME path leaves this request byte disabled. |
| `0x1001d488`–`0x1001d498` | User dictionary exact lookup, request byte `+0x32` | `0x1001dfa0` calls `UserDictionary` virtual slot `+0x10` and merges its returned target strings in order, with initial score 1.0 and tag 4. The stored count field is not used as the float score in this conversion.                                                                                                               |
| `0x1001d4b9` and onward   | Built-in direct lookup and statistical generation  | These stages follow the user entries. The shared merge keeps an earlier candidate when transformed bytes match, and cap checks after the early stages can skip later stages. [Native candidate ranking](RANKING.md)                                                                                                                 |
| `0x1001daac`–`0x1001dac7` | User dictionary prefix lookup                      | With `+0x32` enabled and the token's completion count at `+0x24` positive, `0x1001e0f0` calls virtual slot `+0x14` and merges targets with initial score 1.0 and tag 5. This happens after statistical generation and before the built-in dictionary completion and final cap.                                                      |

An exact learned target can therefore appear ahead of built-in lookup and statistical candidates even when those have a greater underlying score. A learned target already emitted by an earlier stage is suppressed by the shared merge. Prefix matches are a distinct later stage.

## Selection, storage and readback order

1. The commit paths at `0x100ab020` and `0x100ab150` call the learning routine `0x100ab340` at `0x100ab0de` and `0x100ab1fe`. It checks the same setting, bounds-checks the selection, and reads the provenance tag from the parallel vector at `pageIndex × pageSize + selectedIndex`. At `0x100ab3ac`–`0x100ab3b3`, only tags 0 and 4 reach the write. The initial/default candidate record tag is 0, while exact user-dictionary hits explicitly receive 4. There is no requirement here that a tag-0 candidate came exclusively from ML. In particular, the built-in direct lookup conversion initializes its records and writes string and float fields without writing a nonzero tag.
2. The learning routine copies the selected target through `0x100b31a0`, obtains the current source via `0x100a9440`, and invokes `UserDictionary` slot `+0x24` with both strings and a count increment of 1. The `DataManager` slot used by this routine is the same `+0x14` used by decoder creation. The write is conditional on that accessor returning an object.
3. `UserDictionary` slot `+0x24` is `0x100d7e20`. It searches for the exact source-target pair with `0x100d83a0`. It adds one to the previous count or starts a new pair at one, caps the count at `0x7fffffff`, and sets the high bit at `0x100d7f00` before writing. The read path at `0x100d8659`–`0x100d869e` separates the low 31-bit count and the high-bit flag, returning them as `UserDictionaryEntryProto.count` and `is_modified`. The Proto type labels this entry representation. The traced native model backend is `DATrieBasedDictionary`, wired through `0x100d78d0 → 0x100da890 → 0x100dc020`.
4. An existing entry update invokes the backend slot `+0x18` (`0x100dcfd0`), which reaches `0x100ddca0`. The latter writes the word at record offset `+4` at `0x100ddd2e`, then reorders the corresponding range at `0x100ddd67 → 0x100e3af0 → 0x100e5510`. The range comparator uses `0x100db520 → 0x100dd5a0 → 0x100db2b0`. Insertion of a new pair into an existing range also uses `0x100db2b0` through the binary search at `0x100e0060`.
5. The comparator uses source bytes and source length, then the stored word in descending **signed** order, then target bytes and target length for equal words. At `0x100db35e`–`0x100db373` it compares the raw words before masking. Within the learned class (high bit set for both pairs), higher count sorts before lower count. The same comparison puts a high-bit-clear record ahead of a high-bit-set record for the same source if both are present. The supplied assets contain no populated Tamil user dictionary to establish how often mixed classes occur.
6. The exact query uses `0x100d7a90 → 0x100d85d0` with iterator mode 0. The DATrie slot `+0x2c` (`0x100dd290`) constructs the full-match iterator on the direct path, which loads records from the range in index order. Its next method increments the current index. The decoder preserves that order when converting the results to tag-4 candidates. The annotated float score remains 1.0 at creation for all such records. Repeated selections can still move one learned target ahead of another by changing persistent order within the source's range.

The [final ranking trace](RANKING-DETAILS.md#history-and-the-visible-order) covers prefix iteration, early caps, tail reservation, and literal insertion. The [history replay](user-datrie-history.ts) connects decoded index ranges to those stages. Exact lookup keeps the order of its matching range. The forward prefix traversal can emit the same range again, then visits descendant ranges in serialized alphabet-ordinal order. A terminal precedes its descendants. Empty literal prefixes and bytes absent from the alphabet produce no prefix rows (`0x100dd2d2`–`0x100dd2e7`, `0x100dd3ad`–`0x100dd3db`, `0x100e14b0`). The [wildcard exact iterator](DATRIE-WILDCARD.md) emits its matches in alphabet-ordinal order, retaining the slot order within each source.

The [history tests](../../tests/unit/user-datrie-history.test.ts) exercise repeated same-source rows, cursor order that differs from physical slot order, and precedence and deduplication during final merge. The [persistence trace](HISTORY-PERSISTENCE.md) covers the staged lifecycle and explicit import. Validation against a populated native-written user file remains open.

## Reproduce locally

The commands use the [native analysis setup](README.md#reproduce-locally). Redirect any extracted disassembly into `research/local/history/`.

```powershell
bun run cli model show configure
bun run cli protobuf recover
bun run research:native rtti DataManager
bun run research:native rtti UserDictionary
bun run research:native rtti DATrieBasedDictionary
bun run research:native rtti CustomTokenDictionary
bun run research:native rtti UserCache
bun run research:native xref T13nUserDictionaryEnabled
bun run research:native xref enable_user_dictionary
bun run research:native disasm 0x100a46c7 64
bun run research:native words 0x101c41dc 5
bun run research:native disasm 0x100a9240 270
bun run research:native disasm 0x1001d2e0 2300
bun run research:native disasm 0x1003b520 420
bun run research:native disasm 0x1001de20 385
bun run research:native disasm 0x1001dfa0 340
bun run research:native disasm 0x1001e0f0 336
bun run research:native callers 0x100ab340
bun run research:native disasm 0x100ab340 309
bun run research:native disasm 0x100d7e20 310
bun run research:native disasm 0x100d85d0 390
bun run research:native disasm 0x100ddca0 250
bun run research:native disasm 0x100db2b0 365
bun run research:native disasm 0x100dde30 635
bun run research:native disasm 0x100e0060 96
bun run research:native disasm 0x100e3af0 190
bun run research:native disasm 0x100e5a30 235
```
