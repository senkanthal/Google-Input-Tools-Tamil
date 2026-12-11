# Evidence registry

Confidence labels are **Verified**, **Strong evidence**, **Hypothesis**, **Rejected**, and **Unknown**. Run `bun run cli report` for the private JSON registry and `bun run cli doctor` for exact checksums of model inputs.

| ID    | Source and location                                        | Observation and interpretation                                                                                                          | Confidence                                                    | Reproduce                                                                  |
| ----- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| SB-01 | `t13n_ime_plugin.dll`, PE header and certificate directory | Machine `0x14c`, PE32, image base `0x10000000`, certificate offset 2,206,208 length 5,656                                               | Verified                                                      | `bun run cli inspect GoogleInputTools/t13n_ime_plugin.dll`                 |
| SB-02 | Same DLL, offsets below                                    | Tagged file names, complete descriptor messages accepted by Buf, and x86 adjacent immediate operands for exact payload size and address | Verified observation. Registration call targets remain open   | `bun run cli native descriptors`                                           |
| SB-03 | `dictionary.raw`, offsets 0–870188                         | Length-prefixed token table, size-matching header and strictly increasing block offsets                                                 | Verified                                                      | `bun run cli dictionary inspect`                                           |
| SB-04 | `lookups_dictionary.bin`, top-level field 1                | 3,480 records, 2,743 weight 100 and 737 weight 200. Ranking meaning is unknown                                                          | Verified counts                                               | `bun run cli model stats`                                                  |
| SB-05 | `segment_mappings.bin`, field 1 and descriptor             | 70,364 records. Field 3 has exact enum names and values. Source field 4 reaches 31                                                      | Verified layout and range                                     | `bun run cli model stats`                                                  |
| SB-06 | `configure.bin`, fields 1 and 2                            | Tamil language and decoder identifiers, eight model declarations and methods 0, 3, 1                                                    | Verified declarations                                         | `bun run cli model show configure`                                         |
| SB-07 | Native DLL, offsets 1,909,096 and 1,909,672                | DATrie source-path literals. Their presence constrains hypotheses about the dictionary                                                  | Verified presence. Strong evidence of a DATrie implementation | `bun run cli strings GoogleInputTools/t13n_ime_plugin.dll --match trie.cc` |

DLL SHA-256 `fbbbe82cec3490e41e5b2024dddede0fc5ea8272c0c195378149385448d3ae83`.

Dictionary SHA-256 `64e0dd658e9f6020c4f63fa870f50fe647536f9f65a87a4caa0760a90cd19a15`.

| Descriptor                  | DLL offset |  Size |
| --------------------------- | ---------: | ----: |
| ruleset.proto               |  1,863,376 |   209 |
| block_rule.proto            |  1,866,568 |   274 |
| alphabet.proto              |  1,867,320 | 1,297 |
| segment_mappings.proto      |  1,869,368 |   604 |
| soundex_rule.proto          |  1,870,448 |   420 |
| language_pack.proto         |  1,893,480 |   696 |
| user_dictionary_entry.proto |  1,908,800 |   175 |

The Tamil pack manifest labels version `1.1.2.3`. The Windows version resource in the plugin reports `1.1.3.18`. Run `(Get-Item GoogleInputTamil/GoogleInputTools/t13n_ime_plugin.dll).VersionInfo` for the latter. Bind comparisons to hashes in the private inventory.

The native trace confirms nine descriptors against the common registration routine, including two ancillary descriptors. The same trace recovers the indexed word dictionary loader, lookup schema construction and one ranking branch. [Native decoder evidence](native/README.md)

## Decoder selection and ranking

The preferred-image addresses below refer to the plugin hash above.

The [ranking detail trace](native/RANKING-DETAILS.md) follows the 32-row insertion-sort boundary at `0x10042216`, binary32 stores around the second ML sort, and the preservation of tag-5 rows in the completion tail at `0x1003b1f6`. The synthetic tests exercise these branches using authored candidates.

### Scheme selection, Soundex inputs and dictionary persistence

| ID    | Site                                                           | Verified observation                                                                                                                                                       | Reproduce                                                                                                  |
| ----- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| SB-15 | `0x100ae2e8`, `0x100a6531`                                     | The component enumerates its `Schemes` directory. If the saved key does not match, it takes the first registered row.                                                      | [Default scheme selection](native/SCHEME-DEFAULT.md)                                                       |
| SB-16 | `0x1003feb8`, `0x10040549`, `0x1004056b`                       | ASCII source lowercasing precedes search and Soundex. The target validator runs before its canonical rewrites.                                                             | [Soundex input preprocessing](native/SOUNDEX-INPUTS.md)                                                    |
| SB-17 | `0x100a4e1d`, `0x100acedd`, `0x100dd500`                       | IME destruction writes the user dictionary to a sidecar. Setup can promote the sidecar, and the native serializer emits a binary DATrie.                                   | [User dictionary persistence](native/HISTORY-PERSISTENCE.md)                                               |
| SB-18 | `0x100f2061`, `0x101feaec`                                     | An exhaustive table walk recovers 1,012 changed non-ASCII scalars in the statistical worker's UTF-8 lowercase path.                                                        | [Non-ASCII lowercasing](native/NON-ASCII-CASE.md)                                                          |
| SB-19 | `0x401361`, `0x4632d8`, `0x4030e7` in `GoogleInputHandler.exe` | The host installs a Windows per-user registry store. Its settings handler normalizes the Tamil component key and writes the scheme ID as `REG_SZ`.                         | [Windows scheme settings](native/SCHEME-SETTINGS.md)                                                       |
| SB-20 | `0x100dd500`, `0x100ddb80`, `0x100f0670`                       | Three binary components carry individual fingerprints. The envelope fingerprints those values in component order. A synthetic populated file round-trips with these rules. | [DATrie format](native/DATRIE-FORMAT.md) · [Fingerprint trace](native/HISTORY-PERSISTENCE.md#fingerprints) |

### Candidate generation and ranking

| ID    | Site                                     | Verified observation                                                                                                                                 | Reproduce                                        |
| ----- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| SB-08 | `0x100a5280`, `0x100a9240`               | Four relocated switch entries route the configuration to three decoder pointers. Event dispatch chooses one pointer by state.                        | [Decoding modes](native/MODES.md)                |
| SB-09 | `0x10040850`, `0x10040690`               | The statistical expander combines table-specific weights from separate segment types and accumulates contributions by target bytes.                  | [Segment search](native/SEGMENT-SEARCH.md)       |
| SB-10 | `0x1001d4b9`, `0x1003fe60`, `0x1003ac00` | Direct lookups retain row order. The ML batch sorts, conditionally reweights, then sorts again. The shared merge appends unique transformed strings. | [Candidate ranking](native/RANKING.md)           |
| SB-11 | `0x100a9680`, `0x100aa300`               | The collector can insert literal input, and the candidate IPC publisher copies each page in vector order.                                            | [Candidate presentation](native/PRESENTATION.md) |
| SB-12 | `0x100513a0`, `0x100214d0`, `0x1003ad27` | The compiler expands class references into trie entries. The decoder uses a greedy byte walk, and the merge applies target-alphabet rewrites.        | [Canonical transformations](native/CANONICAL.md) |
| SB-13 | `0x100346b0`, `0x100355f0`               | The Soundexer enumerates position-sensitive variants and compares overlapping class masks through a greedy predicate.                                | [Soundex matching](native/SOUNDEX.md)            |
| SB-14 | `0x1001d2e0`, `0x100ab340`, `0x100db35e` | User dictionary matches enter before direct lookup. Eligible commits update counts, and same-source rows are ordered by the stored value.            | [User dictionary learning](native/HISTORY.md)    |
