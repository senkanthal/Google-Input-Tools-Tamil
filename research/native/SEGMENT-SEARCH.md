# Statistical ML segment search

These findings apply to the PE32 DLL identified in [native decoder evidence](README.md). They follow the RTTI-identified ML decoder and its segment reader. The [decoder selection trace](MODES.md) identifies this ML implementation as method 1 in the supplied Tamil pack. [Model profiling](../models/README.md) describes the pack's records.

## Loading the segment table

The model key `t13n.model.segment_mappings` starts at `0x101c5e18`. The relocation at `0x1000f587` selects the exact start, two bytes after the start reported by the ASCII scan. `0x1000f550` constructs the RTTI-identified `SegmentMappingsReader` member callback at `0x1000f5b6` with target `0x10014750`. The callback calls `0x1002eca0`, where `0x1002ed55` installs the `SegmentMappingsTableProto` vtable and `0x1002eda9` parses the mapped bytes.

The generated parser puts `segment_type` at row offset `+0x2c` and `source_segment_prob` at `+0x30` (`0x1004aeea`–`0x1004af5e`). The reader selects the table at `base + 0x2c × segment_type` (`0x1002ee26`–`0x1002ee33`). Within that table, the key is the source string. The value starts at hash node `+0x24`, with a vector of 32-byte target records and the source float at value offset `+0x10`. The loader copies the source float through `0x1002fec0` into the stored value (`0x1002ee29`, `0x1002ff14`, `0x1002ff71`, `0x1002ef51`–`0x1002ef58`). It sizes the target vector from the repeated field count and walks it in record order. Each target's raw string and float go to the output record, with the float at target offset `+0x1c` (`0x1002f155`–`0x1002f195`). No target-weight normalization occurs in that copy loop.

## Expanding a source string

`MLDecoder` vtable `0x101c82b8` has a slot for `0x10020ef0`. That function calls `0x1003fe60`, which calls the recursive expander `0x10040850` with a flag of 1. Recursive calls have a flag of 0. The expander uses exact byte-string hash lookups via `0x10011080` and advances split points by a byte-width table at `0x101c5d10`. It walks proper UTF-8 splits of its source substring. The type names below follow the recovered enum values and the three table offsets.

| Source string looked up    | Type                    | Where checked                                                                                      | Weight passed to the target accumulator                              |
| -------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Entire initial substring   | `PREFIX`, then `SUFFIX` | `0x100408d3`–`0x1004094e`. The base table offsets are `+0x2c` and `+0x58`.                         | Constant 2 for each matching row.                                    |
| Left substring of a split  | `PREFIX`                | `0x10040a11`–`0x10040a59`, with accumulation gated on the initial-call flag.                       | Stored source float.                                                 |
| Left substring of a split  | `SIMPLE`                | `0x10040a5e`–`0x10040a99`, in both initial and recursive calls.                                    | Stored source float.                                                 |
| Right substring of a split | `SUFFIX`                | `0x10040c30`–`0x10040c8b`, after recursively generating candidates for that substring with flag 0. | Stored source float multiplied by the right substring's byte length. |

For each target, `0x10040690` adds `target float × supplied weight × length factor` to the score for that target string. The length factor is 1.5 when the **target** string has more than one UTF-8 character and 1 otherwise (`0x1004079d`–`0x10040800`). An empty target list executes zero iterations. When the left substring has no generated targets, `0x10040aa2`–`0x10040aa6` skips expansion of the corresponding right substring.

The expander memoizes the right-substring result (`0x10040b87`–`0x10040c30`, `0x10040cea`–`0x10040d31`). Before caching, it calls `0x10041600` if the number of right-side results exceeds a supplied bound (`0x10040cb8`–`0x10040cbf`). For a bound of `K`, the routine uses the `K`th-highest score as the cutoff and rebuilds the map from scores strictly above it (`0x10041664`–`0x10041688`, `0x10041754`–`0x10041762`). This retains at most `K − 1` rows and can retain fewer if scores tie at the cutoff. The top-level caller supplies 10 or 50 according to its input flag at `0x1003feca`–`0x1003fed5`. [Pruning trace](ML-FEED.md#writes-to-each-map)

The join loops between `0x10040d8e` and `0x10040ef6` take the Cartesian product of left and right results. They concatenate target strings through `0x1003d410` and add the product of the two accumulated scores to the combined target (`0x10040e50`–`0x10040e84`). Thus matching strings can accumulate evidence from multiple splits or types. A separate join path through `0x10041090` checks the target alphabet's `VOWEL_SUPPRESSOR` static mapping and boundary-symbol predicates (`0x100412d0`–`0x100415d4`). If the checks pass, it constructs an additional target string and adds 1.5 times the pair's score product (`0x10041251`–`0x10041286`).

The [ML insertion trace](ML-FEED.md) follows the exact sequence in which target vectors, recursive results and join variants feed the score accumulator. After segment expansion returns, `0x1003fe60` extracts and orders the generated candidates. Its call to `0x1003fc80` can reweight them through the indexed word dictionary before the Soundex check. The [ranking trace](RANKING.md#statistical-ml-ranking) follows this handoff and the merge with direct lookups.

## Soundex check

The Soundex model branch calls `0x1000f470` from `0x10010179`. Its RTTI-identified callback `0x10014600` calls `0x10033c00`, which parses a `SoundexRuleProto` (`0x10033c9a`–`0x10033ced`). In the ML output path, `0x100400e0` runs two passes through `0x100404f0`. The first, over up to ten ranked candidates, requests the Soundex check and stops at the first candidate that passes. The second runs without that request and checks up to thirty ranked candidates subject to the requested result count (`0x10040159`–`0x1004019b`, `0x10040241`–`0x10040284`).

`0x100404f0` first calls the target-alphabet validator. With its Soundex flag set and the target accepted, it transforms the source and target via their respective alphabet objects before calling `0x10040490`. That wrapper returns success directly if the Soundexer pointer is null or the transformed source exceeds 20 UTF-8 characters. Otherwise it calls `0x10035380` with both transformed strings and both alphabet arguments. The latter calls `0x10034a90` once per side. Its pair search at `0x10036190` returns success on the first pair accepted by `0x100355f0`, or failure after exhausting the combinations. This establishes a boolean check during ML candidate selection. The exact variant-generation and class-matching rules still require tracing.

The native path establishes the arithmetic uses of the two stored floats. Their training-time interpretation and the resulting accuracy on typed Tamil remain open.

## Reproduce locally

Use the iced-x86 setup in [native decoder evidence](README.md). These commands only read the legacy DLL as data. To retain the disassembly, redirect the output into `research/local/segments/`.

```powershell
bun research/native/trace.mts relocs 0x101c5e18
bun research/native/trace.mts rtti SegmentMappingsReader
bun research/native/trace.mts rtti MLDecoder
bun research/native/trace.mts rtti Soundexer
bun research/native/trace.mts disasm 0x1002eca0 1370
bun research/native/trace.mts disasm 0x1002fec0 310
bun research/native/trace.mts disasm 0x1004aee0 185
bun research/native/trace.mts disasm 0x10020ef0 190
bun research/native/trace.mts disasm 0x1003fe60 408
bun research/native/trace.mts disasm 0x10040690 448
bun research/native/trace.mts disasm 0x10040850 2100
bun research/native/trace.mts disasm 0x10041090 1360
bun research/native/trace.mts disasm 0x10041600 590
bun research/native/trace.mts disasm 0x100400e0 670
bun research/native/trace.mts disasm 0x10040490 505
bun research/native/trace.mts disasm 0x10035380 615
bun research/native/trace.mts disasm 0x10036190 137
bun research/native/trace.mts words 0x101c54c0 2
bun research/native/trace.mts words 0x101d7650 2
bun research/native/trace.mts words 0x101c8928 4
```

The image words `0x3fc00000` at `0x101c54c0` and `0x40000000` at `0x101c54c4` are the IEEE 754 binary32 values 1.5 and 2. At `0x101d7650`, the two words `0x00000000` and `0x3ff80000` form the little-endian binary64 value 1.5.
