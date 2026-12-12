# Native built-in word completion order

Preferred virtual addresses refer to the DLL pinned in [native decoder evidence](README.md). This trace follows the candidates already assembled by the shared statistical path and the indexed word reader.

1. The word-completion pass runs only with a reader and a positive completion count smaller than the overall candidate limit (`0x1003af62`–`0x1003af85`). It walks the existing candidate vector in display order and records the first two texts whose tag is different from `2`. A custom token can occupy a protected leading slot even though its text does not seed completion (`0x1003afc8`–`0x1003b0d0`, `0x1003b0f5`–`0x1003b132`).
2. The word reader invokes `0x10025440` separately for each seed (`0x10024e08`–`0x10024e1c`). It encodes the seed and seeks its encoded key in the index. It advances once when the seek result equals that key (`0x100255b2`–`0x100255d0`). It then scores up to 20,000 consecutive matching prefix rows. The optional length penalty uses the signed integer quotient and an encoded byte gap (`0x100255db`–`0x10025668`). A per-seed bounded selector prefers larger signed weights and larger encoded keys on ties (`0x10026195`–`0x100261b7`).
3. The outer completion helper decodes the retained keys into target strings. At `0x10024ec8`–`0x10024edc`, a real row with signed weight `0x7fffffff` becomes `0x7ffffffe`. After processing each seed, the helper adds the seed's original text as a target with marker weight `0x7fffffff` (`0x10024efd`–`0x10024f37`). This happens even when the per-seed result was empty.
4. The first sort groups exact decoded target bytes in ascending order and sorts descending signed weights within each group (`0x10024ca0`–`0x10024d12`, `0x100250e6`–`0x100250f0`). The duplicate pass keeps the first member of each group (`0x10026540`–`0x10026677`). A marker therefore wins against any real row that decoded to either seed, including when that real row came from the other seed or carried the original maximum weight.
5. The helper sorts the unique targets by signed weight descending, deletes the leading marker rows and applies the same completion count to the combined result (`0x10025139`–`0x10025143`, `0x10025205`–`0x10025293`, `0x1002532d`–`0x1002534d`). With at most 32 unique targets, including markers, the final sort uses stable insertion, so the remaining equal-weight rows retain ascending UTF-8 target-byte order (`0x1002641e`, `0x100264d7`–`0x100264e4`, `0x100271f3`–`0x1002721e`). Above that boundary the native partition may reorder ties. Surviving weights eventually become binary32 candidate scores in the caller's shared merge (`0x1003b399`–`0x1003b3a2`).

### Large batches and ties

`0x10025143` enters `0x100263f0` with the number of unique targets, including seed markers. Its comparator at `0x10024d20` compares the signed 32-bit weight at `+0x38` with strict `setg`. `0x10026440` partitions at `0x100269f0`. The equal-pivot band grows as each side advances, and swaps between the band and the remaining ranges can move equal-weight rows away from their incoming target-byte order. The pivot helper at `0x10026ee0` uses first, middle and last through 41 rows. From 42 rows it sorts three spaced triples and then their median values. The recursive budget is reduced to `floor(budget / 2) + floor(budget / 4)` at `0x10026445`–`0x10026453`. The exhausted-budget path at `0x100264f4` builds and drains a heap. Its child selector at `0x10027870` selects the right child when the left and right weights compare equal.

The [completion replay](word-completion.ts) takes decoded text and encoded key bytes from authored fixtures and uses the shared partition and heap moves with the signed-weight comparator. The 32-row and 33-row fixtures differ by one real target, with a seed marker present in both. After marker removal, the 31 visible rows retain byte order within weight ties, while the 32 visible rows show the partition permutation. The 41-row and 42-row fixtures also exercise the pivot change. These are synthetic permutations derived from the static sort and the supplied seed order. The existing [ranking replay](ranking-replay.ts) covers the later merge and protects learned prefix rows during tail trimming.

### Heap fallback

The handoff at `0x10026430`–`0x10026432` occurs when the inherited budget reaches zero and the current subrange still contains more than 32 rows. A short subrange still uses insertion sort. `0x1002651a` calls the heap builder at `0x10026fa0`, which starts at the last parent (`floor(length / 2) − 1`) and works back to index zero. `0x1002707d` passes each parent's saved row into the hole adjustment routine at `0x10027840`.

`0x1002784f` computes the right-child index as `2 × hole + 2`. When both children exist, `0x10027867`–`0x1002787b` calls the strict comparator with the right child first and moves the left child up only if the right weight is greater. Equal children therefore promote the right child. If only the left child exists, `0x100278c4`–`0x10027900` promotes it. Once the hole reaches a leaf, the helper at `0x10027930` rises toward the original hole only while the parent outweighs the saved row (`0x1002795f`–`0x1002796a`). An equal saved row stays in the current hole. The drain at `0x10027100` calls `0x100279f0` to save the final row, write the heap root into its slot, and refill the root with that saved row over the remaining heap. Moving the smallest weight to the end on each drain step produces descending weight order.

The [heap fixture](../../tests/unit/completion-heap.test.ts) starts the sorter with a normal 144-row budget. Its authored weights keep one partition large through the sequence `144, 108, 81, 60, 45, 33, 24, 18, 13, 9, 6, 4, 3, 1, 0`. The replay falls back on `rows[110..144)` with 34 rows still pending. The six trailing equal weights have IDs `118, 76, 97, 55, 34, 139`. Changing the replay to choose the left child on ties changes that permutation.

## Reproduce locally

Use the [native analysis setup](README.md#reproduce-locally) to read the DLL as data. The test does not depend on the DLL.

```powershell
bun run research:native disasm 0x1003af30 1240
bun run research:native disasm 0x10025440 790
bun run research:native disasm 0x10026195 105
bun run research:native disasm 0x10024d40 1860
bun run research:native disasm 0x1002532d 128
bun run research:native disasm 0x10024ca0 148
bun run research:native disasm 0x10026540 320
bun run research:native disasm 0x100263f0 265
bun run research:native disasm 0x100269f0 710
bun run research:native disasm 0x10026ee0 180
bun run research:native disasm 0x10026fa0 315
bun run research:native disasm 0x10027100 96
bun run research:native disasm 0x10027840 430
bun run research:native disasm 0x100279f0 225
bun test tests/unit/word-completion.test.ts tests/unit/completion-heap.test.ts
```
