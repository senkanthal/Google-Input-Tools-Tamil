# Soundex variant generation and matching

The [Soundex input trace](SOUNDEX-INPUTS.md) covers source lowercasing,
target validation and canonical rewrites before this matcher.

This trace applies to the PE32 DLL identified in [native decoder evidence](README.md) and the Tamil `soundex_rules.bin` with SHA-256 `17183ece13f87bc42541131c7dc2d020f5cd1db12b1c31bc5efcf1ddebd897df`. In the [ML selection path](SEGMENT-SEARCH.md#soundex-check), `0x10040490` bypasses Soundex when the Soundexer is absent or the transformed source exceeds 20 UTF-8 characters. Otherwise `0x10035380` builds variants for both transformed strings, using the language keys supplied by their alphabet objects. `0x10036190` checks pairs in source-variant order and returns on the first accepted pair (`0x100361ac`–`0x10036215`).

## Model loading

`0x10033c00` parses the `SoundexRuleProto` and calls the class loader at `0x10034fe0` followed by the language-rule loader at `0x10033d60`. The class loader starts with bit 0, ORs the current bit into every listed label's 64-bit mask, then shifts the bit once for the next row (`0x10035038`–`0x10035091`, `0x1003523c`–`0x1003525a`). A label can belong to several classes. Two masks match if their intersection is nonzero, which makes class matching nontransitive. In this pack `R` intersects both `t` and `r`, while `t` and `r` have disjoint masks.

The loader skips any rule with an empty token or label string (`0x10033f8a`–`0x10033f9e`). A token starting with `^`, `~` or `$` is stored as written. Other tokens produce all three prefixed keys (`0x10033fa4`–`0x10034105`). The marker strings at `0x101c8c7c`, `0x101c8c80` and `0x101c8c84` have first bytes `5e`, `7e` and `24`. The set insert at `0x10036f10` keeps the distinct label strings for each key. Position-specific and ordinary rules can therefore contribute alternatives to the same key. The loader converts each alternative to a sequence of masks, sorts the sequences lexicographically by unsigned mask and removes equal sequences (`0x10034186`–`0x10034194`, `0x1003445c`–`0x10034492`, comparator at `0x10037e10`, equality at `0x10037f90`).

| Label syntax or lookup              | Effect                                                                                                                                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordinary alphabetic byte            | Looks up the single-byte label (`0x10034d00`–`0x10034d22`). The byte classifier uses mask `0x103` at `0x101111a5`, with the default table pointer at `0x101f5f80`. The ASCII digit entries at `0x10140960`–`0x10140972` are `0x0084` and fail this test. |
| Period                              | Takes the period and the following byte as one label unit and advances over both (`0x10034de2`–`0x10034e37`). For example, `.yn` produces `.y` followed by `n`.                                                                                          |
| Other byte                          | Skips the byte (`0x10034de6`, `0x10034fb0`–`0x10034fd4`). The English and Tamil digit-label rules in the supplied pack therefore compile to empty sequences.                                                                                             |
| Unit whose mask intersects `.z`     | Omits the unit (`0x10034f0c`–`0x10034f26`). `.z` and `.V` share a class in this pack, so the standalone Tamil pulli rule produces an empty sequence. The `.v` and `.z` mask keys are the byte strings at `0x101c8de4` and `0x101c8de8`.                  |
| Unit with no entry in the class map | Skips the unit (`0x10034e51`–`0x10034e5d`, `0x10034f8e`–`0x10034fae`). Every parsed label unit from the supplied model has a class-map entry.                                                                                                            |

## Variant generation

`0x10034a90` looks up the language's rule table and emits no variants if it is absent (`0x10034ac7`–`0x10034ad3`). For valid UTF-8, the recursion at `0x100346b0` enumerates spans starting with one code point and extends them in increasing length using the byte-width table at `0x101c5d10`. A span at the start uses `^` even if it spans the entire word. Otherwise a span ending at the word boundary uses `$`, and other spans use `~` (`0x10034766`–`0x10034869`). Each exact key lookup enumerates its sorted mask sequences. The recursion appends one sequence, visits the remainder of the word, then restores the previous sequence (`0x100348c0`–`0x10034923`). With no key at a one-code-point span, it recurses past that code point without appending a mask. Longer spans with no key have no such branch (`0x100349a5`–`0x100349f9`). An existing rule whose compiled sequence is empty still follows the rule path.

The search is depth-first. At the end of the input it appends the current sequence, including an empty sequence when every character was skipped or consumed by silent rules (`0x10034733`–`0x1003474c`). Distinct paths can emit identical sequences. The recursion checks the output length before each visit and stops appending at 10,000 variants (`0x1003470f`–`0x1003472d`). This bound counts duplicate sequences.

## Pair comparison

`0x100355f0` rejects a pair if either initial sequence is empty (`0x10035643`–`0x1003566f`). Otherwise it advances two indices greedily. Each step takes the first applicable action below. A vowel here is any mask that intersects the `.v` mask. The native debug string ` is semi-vowel` at `0x101c8e1c` describes the skipped unit in the vowel branches.

| Priority | Condition and action                                                                                                                                                                                                            | Instructions                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 1        | Both current masks intersect. Advance both indices.                                                                                                                                                                             | `0x10035754`–`0x1003586e`                            |
| 2        | One side's current unit is a noninitial vowel, the other's current unit is outside the vowel class, and the first side's next unit intersects that other current unit. Advance the vowel side only. Check source before target. | `0x10035873`–`0x100359a6`, `0x100359a6`–`0x10035ac2` |
| 3        | One side's current mask intersects its immediate predecessor. Advance that side only. Check source before target, even if the opposite side is exhausted.                                                                       | `0x10035acb`–`0x10035bac`, `0x10035bb1`–`0x10035c85` |
| 4        | Both sides still have a current unit. One current unit is a noninitial vowel and the other is outside the vowel class. Advance the vowel side only. Check source before target.                                                 | `0x10035c8a`–`0x10035d96`, `0x10035d9f`–`0x10035e94` |
| 5        | Both indices reached the end, or one side reached the end and the other has exactly one unit whose mask intersects `.vie`. Accept. Otherwise reject.                                                                            | `0x10035690`–`0x1003574f`, `0x10035e9d`–`0x10036182` |

The four-byte `.vie` key is at `0x101c8e4c`. Its class also contains `a` in the supplied model. Ordinary vowel skipping requires a current unit on both sides. The trailing exception is determined by `.vie`, independent of the ordinary vowel check.

## Model probes

The [probe command](probe-soundex.mts) decodes the model and applies the traced logic to valid input at the Soundexer boundary. The results below come from that reconstruction, which begins after the alphabet transformations and ends before candidate display.

| English input | Tamil input | Reconstructed result                                                                                                                  |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `ng`          | `ங`         | Accepts using the `.g` variant. The source also emits `n` + `k` and `.y`.                                                             |
| `tc`          | `ட்ச`        | Accepts through `C`. The source emits four variants, including two copies of `t` + `k` from different paths.                          |
| `n`, `gn`     | `ஞ`         | Both accept through one of the two retained target alternatives, `n` and `.y`.                                                        |
| `l`           | `இல`        | Accepts through the anchored `^இல` rule. Splitting the word also yields `i` + `l`.                                                    |
| `kok`         | `கவக`       | Accepts through `~வ`, which supplies `o` as an alternative to `v` in the interior.                                                    |
| `kao`         | `கவ்`        | Accepts through `$வ்`. The same suffix rule is unavailable when `வ்` is the whole word.                                                 |
| `a!b`, `a1b`  | `அப`        | Both accept. The unrecognized `!` follows the one-character skip branch, while `1` has an existing rule that emits an empty sequence. |
| `kk`, `ka`    | `க்`         | Both accept. The first collapses an adjacent match and the second uses the `.vie` terminal class.                                     |
| `ke`          | `க்`         | Rejects. `e` is outside the `.vie` class.                                                                                             |
| `k`           | `அக்`        | Rejects. The initial vowel cannot be skipped.                                                                                         |
| `kai`         | `கர்`        | Accepts. After `k`, skipping `a` exposes `i`, which intersects `r`.                                                                   |
| `1`           | `௧`         | Rejects because both variants are empty.                                                                                              |

Twenty characters of repeated `ng` produce 10,000 variants in the probe. Exact Soundex inputs produced by the two upstream alphabet transformations for real typing events, and the effect on candidate accuracy, remain to be measured. The reconstruction covers valid inputs and the ASCII labels in the supplied model. Malformed UTF-8 handling and classification under other runtime locales remain open.

## Reproduce locally

Use the static setup in [native decoder evidence](README.md). Keep the command output under `research/local/soundex/`.

```powershell
New-Item -ItemType Directory -Force research/local/soundex | Out-Null
bun research/native/probe-soundex.mts
bun research/native/trace.mts disasm 0x10033c00 2480
bun research/native/trace.mts disasm 0x100346b0 990
bun research/native/trace.mts disasm 0x10034a90 275
bun research/native/trace.mts disasm 0x10034ba0 1081
bun research/native/trace.mts disasm 0x10034fe0 912
bun research/native/trace.mts disasm 0x10035380 616
bun research/native/trace.mts disasm 0x100355f0 2976
bun research/native/trace.mts disasm 0x10036190 136
bun research/native/trace.mts disasm 0x1011118a 48
bun research/native/trace.mts words 0x101c8c7c 3
bun research/native/trace.mts words 0x101c8de4 2
bun research/native/trace.mts words 0x101c8e4c 1
bun research/native/trace.mts words 0x101f5f80 1
bun research/native/trace.mts words 0x10140960 5
```
