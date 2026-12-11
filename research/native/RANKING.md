# Native lookup and statistical candidate ordering

These preferred-image addresses refer to the x86 DLL and checksum in the [native decoder evidence](README.md). The [decoder selection trace](MODES.md) identifies method `1` in the Tamil pack as `StatisticalMLDecoder`. Method `2` also reaches the shared lookup and merge code through `StatisticalRBDecoder`. The [ranking details](RANKING-DETAILS.md) cover ties, numeric stores and final history precedence. The [IME presentation trace](PRESENTATION.md) follows the subsequent candidate collection and publication steps.

## Direct lookup weights

The Tamil lookup file contains 3,480 rule records across 3,479 exact source strings. The weights are `100.0` in 2,743 records and `200.0` in 737. The only source with two records stores `200.0` before `100.0`, with distinct targets. The model's single mixed row is consistent with both serialized order and descending weight. The native write and read paths distinguish them.

| Address                                               | Verified behavior                                                                                                                                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0x100232d0`, `0x10023320`–`0x1002335b`               | Iterates the decoded `T13NRuleSetProto` in message order. Uses its source key and appends a target record to the key's vector.                                                                                                             |
| `0x10023ba0`, `0x10023c22`, `0x10023570`–`0x10023610` | Copies the rule float into the target record at `+0x1c`. The vector append copies it again and advances the end pointer by 32 bytes.                                                                                                       |
| `0x1000cb5a` → `0x10020db0` → `0x1001d0e0`            | The statistical ML creator passes the lookup object from the accessor at `0x1000f710` into the shared constructor, which stores it at decoder `+0x30`.                                                                                     |
| `0x1001d4b9`–`0x1001d5c3`                             | Looks up the prepared input string with exact key equality. Takes the first `min(requested maximum, row count)` records in row order and copies the float into the shared candidate record at `+0x1c`. Calls the merge via vtable `+0x0c`. |

The direct `100.0` and `200.0` values arrive at the shared candidate merge unchanged as candidate scores. Their training-time meaning remains unknown.

## Statistical ML ranking

`MLDecoder` vtable `0x101c82b8` runs shared candidate assembly at slot `+0x08`, merge at `+0x0c`, and statistical generation at `+0x10`. The shared assembly calls the last slot at `0x1001d7bf`, after lookup results and its early cap check. Statistical generation at `0x10020ef0` calls `0x1003fe60` and copies its returned vector into shared candidate records.

1. [Segment search](SEGMENT-SEARCH.md) accumulates generated target contributions under their byte-string keys at `0x100407df`–`0x10040800`. During extraction at `0x1003fbe3`–`0x1003fc25`, the accumulated float is divided by the key's byte length. The map node's string begins at `+0x08`, and its length field is at node `+0x18`.
2. `0x1003ff9b` and `0x1003ffc3` call the same descending float sort. The strict less-than comparison at `0x10042aa7`–`0x10042ab5` moves a larger score ahead. Insertion sort preserves the input order of equal scores through 32 rows. The partition path for larger arrays can move equally scored rows, using scores alone to form the pivot band.
3. Between the two sorts, `0x1003fc80` walks the ordered vector while scores are at least the float `0.001` (word `0x3a83126f` at `0x101c54cc`). When the indexed reader is present, it transforms the candidate string via `0x1002bd70` and calls `0x10025820`. A positive signed result replaces the candidate string with the transformed string and multiplies the score at `0x1003fda5`–`0x1003fdb0`. The loop stops after 20 positive updates or when its score cutoff or vector end is reached.
4. `0x10025820` obtains the indexed-word weight used in that multiplier. On an exact encoded key match it returns the decoded varint through its output argument. On an exact miss it accumulates up to 20,000 encoded-prefix matches, adding each payload after a signed arithmetic right shift by the encoded byte-length gap. The x86 shift masks that count to five bits. The ML caller checks the resulting integer for positivity and ignores the exact-match boolean. This is a separate use of the indexed dictionary from the bounded [prefix-completion ranking](README.md#dictionary-candidate-ranking).
5. `0x100400e0` tries at most the first 10 sorted records in a validation pass that requests the Soundex check. It moves the first passing record to the output and erases it from the working vector. It then scans at most 30 records from the residual vector with the Soundex check disabled and stops admitting residual records once the requested count is reached. If the second emitted score exceeds the first, it writes the second score plus `1.0` to the first at `0x10040369`–`0x10040381` and retains the assembled order.

## Shared merge, deduplication and limits

The shared merge at `0x1003ac00` preserves the order of the destination followed by the accepted incoming records. When both vectors are nonempty and the last destination score is less than or equal to the first incoming score, `0x1003ac8d`–`0x1003acd9` adds that first incoming score to every existing destination score. An unordered comparison skips the adjustment. This adjustment leaves the incoming scores unchanged and does not reorder either vector.

The merge transforms each incoming string via the target-alphabet object when that pointer is present. It compares the resulting bytes and length to every string already in the destination. A matching output keeps the earlier record, including for two strings that transform to the same bytes in a single incoming batch. A unique output appends at `0x1003ae93`. The transformation is called through `0x1002bd50`. Its correspondence to Unicode normalization forms remains unresolved.

The requested count comes from the current 40-byte input token at `+0x20`. Shared assembly can return at the cap before reaching statistical generation, including after direct lookup at `0x1001d5df`–`0x1001d5e5`. If assembly continues, it passes the token's field at `+0x24` and the requested count to the bounded word-completion merge at `0x1001dadc`, then truncates the resulting vector to the requested count at `0x1001daf7`–`0x1001daff`. The [completion pass](RANKING-DETAILS.md#history-and-the-visible-order) can retain prefix history from a trimmed tail ahead of built-in completions. Certain flags enable extra stages before generation and near the final cap. Native candidate parity across IME states remains unmeasured.

## Reproduce locally

Set up the optional static disassembler as described in the [native decoder evidence](README.md#reproduce-locally). The commands read private assets as data.

```powershell
bun run cli model stats
$lookup = bun run cli model show lookups_dictionary | ConvertFrom-Json
$lookup.rule | Group-Object -Property source -CaseSensitive | Where-Object Count -gt 1 |
  ForEach-Object { [pscustomobject]@{ Count = $_.Count; Weights = $_.Group.weight -join ', ' } }
bun research/native/trace.mts rtti MLDecoder
bun research/native/trace.mts disasm 0x1000cac0 256
bun research/native/trace.mts disasm 0x10020db0 128
bun research/native/trace.mts disasm 0x1001d0e0 224
bun research/native/trace.mts disasm 0x100232d0 208
bun research/native/trace.mts disasm 0x10023570 184
bun research/native/trace.mts disasm 0x1001d2e0 2270
bun research/native/trace.mts disasm 0x1003ac00 810
bun research/native/trace.mts disasm 0x1003fba0 691
bun research/native/trace.mts disasm 0x1003fe60 820
bun research/native/trace.mts disasm 0x10025820 590
bun research/native/trace.mts disasm 0x100400e0 940
bun research/native/trace.mts disasm 0x10042200 450
bun research/native/trace.mts disasm 0x10042a20 312
bun research/native/trace.mts words 0x101c54cc 1
bun research/native/trace.mts words 0x101d7620 2
```
