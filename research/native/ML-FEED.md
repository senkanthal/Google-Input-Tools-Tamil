# Native ML accumulator inputs

The [accumulator trace](ML-ACCUMULATOR.md) describes how a stream of insertions becomes a linked list for the first sort. This trace follows the producers of that stream in the [pinned Tamil plugin](README.md). A row's first insertion can place its bucket or trigger growth. Later contributions to the same byte string update its score in place.

## Whole token and split order

`0x1003fe60` [lowercases the source](SOUNDEX-INPUTS.md#source-string) and constructs two separate maps at `0x1003feef` and `0x1003ff06`. The first collects complete target strings. The second memoizes suffix maps for this expansion call. `0x1003ff2a` calls the recursive expander `0x10040850` with the initial flag set and a suffix pruning bound of 10 if the caller's byte flag is set, or 50 otherwise (`0x1003feca`–`0x1003fed5`).

1. The initial call feeds an exact whole-token `PREFIX` row, then a whole-token `SUFFIX` row, into the output map. Both weights are 2. It then visits proper splits by increasing source byte offset, advancing one UTF-8 character at a time (`0x100408d3`–`0x10040976`, `0x10040fb8`–`0x10040fd9`). A recursive call skips the whole-token rows. The expander has no whole-token `SIMPLE` lookup.
2. Each split gets a fresh left map (`0x10040a00`). The initial call feeds a matching left `PREFIX` row, then the left `SIMPLE` row. Recursive calls feed only `SIMPLE`. Both use the row's stored source float. If the left map stays empty, the split finishes before the right substring's cache lookup (`0x10040a3e`–`0x10040aa6`).
3. The right substring is an exact byte-string key in the shared cache. A hit selects the stored map and jumps to the join. A miss creates an empty map, calls the expander on the right substring with the initial flag clear, then contributes the exact right `SUFFIX` row, weighted by the source float times the suffix's byte length. It prunes only when the right map size exceeds the bound, then caches the map, even when empty (`0x10040b87`–`0x10040d31`). The same suffix can be reached by different paths through the split recursion. The first miss performs the depth-first expansion, and subsequent hits skip expansion, the `SUFFIX` append and pruning.
4. For each split, the join walks **right rows in the outer loop and left rows in the inner loop**. Both loops advance forward through their maps' lists from the sentinel successor. The first pair `(L₁, R₁)` is followed by `(L₂, R₁)` when another left row exists. The left walk restarts at its head for the next right row (`0x10040d8e`–`0x10040dab`, `0x10040ed3`–`0x10040ef6`). Each pair immediately feeds `left target + right target`, then attempts the optional vowel-suppressor join before advancing to the next pair. The next split begins after the current join finishes.

## Writes to each map

| Producer      | Sequence and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Segment row   | `0x10040690` consumes the stored target vector from beginning to end in 32-byte steps (`0x100406df`, `0x10040814`–`0x1004081e`). The loader preserves the repeated target record order. On a miss `0x10041990` inserts a zero-score node via `0x10041a4e`. The subsequent insert attempt at `0x10040754` resolves to the existing node, which receives the weighted contribution at `0x100407df`–`0x10040800`.                                                                                                                                      |
| Ordinary pair | `0x10040dd4` concatenates the two target strings. `0x10040e25` resolves that key and `0x10040e84` stores the previous score plus the pair's score product.                                                                                                                                                                                                                                                                                                                                                                                          |
| Optional pair | `0x10040eac` calls the variant helper once per ordinary pair. `0x100412d0` requires a nonempty target `VOWEL_SUPPRESSOR` mapping and checks the first symbol on the right and last symbol on the left of both the source and target. The four checks call `0x1002bc40`, which accepts alphabet class 1 or 8. On success, the helper inserts `left target + suppressor + right target` once at `0x1004122e`. `0x10041286` stores the previous score plus 1.5 times the pair product, using the binary32 product passed at `0x10040e97`–`0x10040e9f`. |
| Suffix prune  | `0x10041664`–`0x10041688` submits the old list's forward traversal of scores to a bounded heap and reads its cutoff. `0x10041754`–`0x10041810` traverses that same old list again and submits only rows whose stored scores are strictly above the cutoff to a fresh map via `0x100417f8`. Equal-cutoff rows all drop. The join sees the rebuilt map's traversal, which reflects the new bucket occupancy and growth.                                                                                                                               |
| Bucket growth | `0x10042137` resubmits already inserted nodes in the old list's order. The growth path contributes no new target strings or scores.                                                                                                                                                                                                                                                                                                                                                                                                                 |

For an authored example, assume the left and right maps traverse as `[a, b]` and `[x, y]`. With the variant available only for the first pair, the join submits `ax`, `a` + suppressor + `x`, `bx`, `ay`, `by` in that order. This is the event sequence given those traversals. The accumulator's bucket rules determine what order the score sort then sees.

When a suffix map exceeds the bound `K`, the cutoff is the `K`th-highest stored score. The heap helper first fills `K + 1` slots, moves its minimum to the last slot, and adjusts the heap over the first `K` slots (`0x1001b16c`–`0x1001b1da`). Further scores replace the root only when strictly larger, using that last slot as scratch (`0x1001b1f1`–`0x1001b27e`). The cutoff accessor returns the root (`0x1001b30c`–`0x1001b311`). The rebuild's strict comparison keeps at most `K − 1` scores. A suffix already at `K` bypasses pruning.

The [synthetic feed replay](ml-feed.ts) accepts an already normalized source, authored UTF-8 segment rows with finite scores, and a caller-supplied vowel-suppressor predicate. It derives the cutoff by ranking a copy of the stored scores and feeds survivors into a fresh accumulator in their old traversal order. It records cache lookups, pruning, and join submissions and returns the accumulator's rows before normalization. The [tests](../../tests/unit/ml-feed.test.ts) exercise shared suffix caching, the pruning cutoff and ties, and the order of ordinary and suppressor joins. Exact candidate parity on real input remains unmeasured. See [segment search](SEGMENT-SEARCH.md) for model layout and contribution arithmetic.

## Reproduce locally

Use the [static analysis setup](README.md#reproduce-locally).

```powershell
bun run research:native callers 0x10040850
bun run research:native callers 0x10040690
bun run research:native callers 0x10041d90
bun run research:native disasm 0x1003fe60 408
bun run research:native disasm 0x10040690 448
bun run research:native disasm 0x10040850 2100
bun run research:native disasm 0x10041090 1360
bun run research:native disasm 0x1002bc40 79
bun run research:native disasm 0x10041600 590
bun run research:native disasm 0x1001b120 501
bun run research:native disasm 0x10041990 258
bun test tests/unit/ml-feed.test.ts
```
