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
