# Format specifications

## Protobuf

The DLL embeds standard proto2 descriptors. The T13N package is `i18n_input.engine.t13n`. `model validate` uses Buf's dynamic descriptor registry to parse each file.

| File                                         | Recovered or matching message                        |
| -------------------------------------------- | ---------------------------------------------------- |
| `configure.bin`                              | `ime_goopy.components.proto.LanguagePackDescription` |
| `lookups_dictionary.bin`                     | `T13NRuleSetProto`                                   |
| `segment_mappings.bin`                       | `SegmentMappingsTableProto`                          |
| `soundex_rules.bin`                          | `SoundexRuleProto`                                   |
| `source_alphabet.bin`, `target_alphabet.bin` | `Alphabet`                                           |

The lookup model's rule message has required strings `source` (1) and `target` (2) and optional float `weight` (3). Native code in the lookup-model reader initializes a `T13NRuleSetProto` at VA `0x1002322b` and passes the mapped data to its parser at VA `0x10023275`. [Native decoder evidence](native/README.md)

The segment table contains messages with `source_segment` (1, required string), `target_mappings` (2, repeated message), `segment_type` (3, required enum), `source_segment_prob` (4, optional float), and `source_segment_count` (5, optional int32). Target messages have `segment` (1, required string) and `probability` (2, required float). The enum declares `SIMPLE=0`, `PREFIX=1`, `SUFFIX=2`, and `SEGMENT_TYPE_SIZE=3`. Native application semantics remain open. The literature term “probability” describes the field name. Values of source field 4 above 1 and candidate sums below 1 require care before interpreting them statistically.

The target alphabet has 70 character records and the source alphabet has 62. Decode the full nested schemas with `bun run cli protobuf recover`. The private report includes descriptor records, enums, defaults and decoded model data.

## Indexed dictionary

`dictionary.raw` is 28,450,948 bytes. The token count and each token byte length use unsigned varints. Here the count is 64 and every length fits in one byte. The unique UTF-8 tokens and their lengths fill bytes 1–256. The first nine bytes are `40 03 e0 af 8d 03 e0 ae 95`.

| Decimal offset | Observed little-endian field                             |
| -------------: | -------------------------------------------------------- |
|            257 | 28,450,691, exactly the remaining bytes from this offset |
|            261 | 217,478, the number of u32 offsets                       |
|            265 | 16                                                       |
|            269 | 3,479,639, whose ceiling divided by 16 equals 217,478    |
|            273 | Signed -1 sentinel                                       |
|            277 | First relative block offset, 0                           |
|        870,189 | First indexed data block                                 |

Each of the 217,478 relative offsets is strictly increasing and points to the start of a front-coded block at a base of 870,189. Inter-block gaps span 86–837 bytes. The last block starts at 28,450,880 and holds seven records in 68 bytes. All other blocks hold 16 records. Every block begins a fresh shared-prefix sequence with a zero prefix length. The portable reader validated all 3,479,639 records in strictly increasing token-ID order. [Indexed dictionary record format](dictionary/FORMAT.md)
