# Tamil Protobuf model relationships

Run `bun research/models/profile.mts` from the repository root with the supplied assets available. The script decodes each model with the recovered proto2 descriptors and reads the indexed dictionary token header. It writes input SHA-256 hashes, aggregate counts, and exact exceptions to the ignored `research/local/models/profile.json`. The profile uses the `TAMIL_ASSET_ROOT` override supported by the existing CLI. The observations below apply to the pack identified by those hashes.

## Segment mappings

| Descriptor enum | Records | No candidates | Candidate sum near 1 | Nonempty sum below 1 | Source field 4 above 1 | Source field 4 maximum |
| --------------- | ------: | ------------: | -------------------: | -------------------: | ---------------------: | ---------------------: |
| `SIMPLE`        |   4,900 |         2,370 |                1,780 |                  750 |                    592 |                     31 |
| `PREFIX`        |  31,262 |         1,262 |               28,571 |                1,429 |                  6,762 |                      4 |
| `SUFFIX`        |  34,202 |         1,570 |               30,113 |                2,519 |                  5,228 |                      6 |

The 70,364 records have unique raw `(source_segment, segment_type)` keys. Of 55,391 distinct source strings, 12,409 appear under two types and 1,282 under all three. Among those 13,691 shared sources, 3,519 have identical ordered target lists and 3,317 have identical ordered lists including weights. Both totals include 250 sources with empty lists under every recorded type. Collapsing all observed records to a single row per source would discard differences in stored candidates or weights.

Field 4 (`source_segment_prob`) is explicitly present in every record. Field 5 (`source_segment_count`) is absent in every record. Presence is measured on decoded message own properties because the proto2 object exposes scalar defaults through its prototype.

Each row stores at most seven candidates, with weights in nonincreasing order and no repeated raw strings. Using a tolerance of `0.00001`, 4,698 nonempty rows sum below 1 and zero sum above 1. Underfilled sums occur at every list size, including 1,690 one-candidate rows. A seven-entry cap alone cannot explain the underfilled sums. Runtime treatment of empty lists, residual weight, and the segment types remains open.

Applying Unicode NFC to the 49,127 distinct segment targets changes 410 strings and yields 48,731 distinct normalized targets. It creates within-row duplicate targets in 528 records. The 3,066 distinct lookup targets include one string changed by NFC, with no change in the distinct count. These are comparisons of stored strings under Unicode normalization. The legacy decoder's normalization and duplicate handling remain unverified.

## Alphabet coverage

Each alphabet entry contains one code point. Coverage compares literal code points in model strings to the same side's alphabet entries.

| Alphabet    | Corpus                   | Distinct observed code points | Code points absent from alphabet | Records with an absent code point |
| ----------- | ------------------------ | ----------------------------: | -------------------------------: | --------------------------------: |
| Source (62) | Segment sources          |                            30 |                                4 |                                28 |
| Source (62) | Lookup sources           |                            27 |                                1 |                                 1 |
| Source (62) | English Soundex tokens   |                            62 |                                0 |                                 0 |
| Target (70) | Segment targets          |                            47 |                                0 |                                 0 |
| Target (70) | Lookup targets           |                            47 |                                0 |                                 0 |
| Target (70) | Dictionary header tokens |                            64 |                                2 |                                 2 |
| Target (70) | Tamil Soundex tokens     |                            73 |                                3 |                                 4 |

The extra segment source points are ASCII punctuation or spacing. The two dictionary exceptions are in the Tamil Unicode block, while the Tamil Soundex exceptions are ASCII symbols. Applying NFC or NFD to both sides of each comparison leaves the exception counts unchanged. The dictionary header's two exceptions also show that its token table and the declared target alphabet differ.

Both alphabet models have zero `normalization_rules` entries. The target model also stores three `canonical_patterns`, one validator and one special static mapping. Whether and when the decoder applies those fields requires separate evidence.

## Soundex

| Rule set       | Rule records | Distinct tokens | Tokens with multiple labels | Distinct labels | Labels absent from classes | Tokens also stored as exact segments on that side |
| -------------- | -----------: | --------------: | --------------------------: | --------------: | -------------------------: | ------------------------------------------------: |
| English (`en`) |           94 |              91 |                           2 |              32 |                         12 |                                                54 |
| Tamil (`ta`)   |           95 |              93 |                           2 |              47 |                         21 |                                                63 |

The two sets share 30 labels. The 21 class records contain 29 distinct labels, with 10 labels occurring more than once and 17 pairs of classes sharing at least one label. Three class labels do not appear in either language's rules. The stored class rows overlap, and exact token keys can have multiple rule labels. A one-label map per token or a disjoint partition of labels would lose observed structure. Rule order, repeated-token resolution, class matching, and whether ASCII symbols have a special role remain open.

Type-check the research command with `bun x --no-install tsc -p research/models/tsconfig.json`.
