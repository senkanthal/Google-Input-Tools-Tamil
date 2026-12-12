# Native built-in word completion order

Preferred virtual addresses refer to the DLL pinned in [native decoder evidence](README.md). This trace follows the candidates already assembled by the shared statistical path and the indexed word reader.

1. The word-completion pass runs only with a reader and a positive completion count smaller than the overall candidate limit (`0x1003af62`–`0x1003af85`). It walks the existing candidate vector in display order and records the first two texts whose tag is different from `2`. A custom token can occupy a protected leading slot even though its text does not seed completion (`0x1003afc8`–`0x1003b0d0`, `0x1003b0f5`–`0x1003b132`).
2. The word reader invokes `0x10025440` separately for each seed (`0x10024e08`–`0x10024e1c`). It encodes the seed and seeks its encoded key in the index. It advances once when the seek result equals that key (`0x100255b2`–`0x100255d0`). It then scores up to 20,000 consecutive matching prefix rows. The optional length penalty uses the signed integer quotient and an encoded byte gap (`0x100255db`–`0x10025668`). A per-seed bounded selector prefers larger signed weights and larger encoded keys on ties (`0x10026195`–`0x100261b7`).
3. The outer completion helper decodes the retained keys into target strings. At `0x10024ec8`–`0x10024edc`, a real row with signed weight `0x7fffffff` becomes `0x7ffffffe`. After processing each seed, the helper adds the seed's original text as a target with marker weight `0x7fffffff` (`0x10024efd`–`0x10024f37`). This happens even when the per-seed result was empty.
4. The first sort groups exact decoded target bytes in ascending order and sorts descending signed weights within each group (`0x10024ca0`–`0x10024d12`, `0x100250e6`–`0x100250f0`). The duplicate pass keeps the first member of each group (`0x10026540`–`0x10026677`). A marker therefore wins against any real row that decoded to either seed, including when that real row came from the other seed or carried the original maximum weight.
5. The helper sorts the unique targets by signed weight descending, deletes the leading marker rows and applies the same completion count to the combined result (`0x10025139`–`0x10025143`, `0x10025205`–`0x10025293`, `0x1002532d`–`0x1002534d`). With at most 32 unique targets, including markers, the final sort uses stable insertion, so the remaining equal-weight rows retain ascending UTF-8 target-byte order (`0x1002641e`, `0x100264d7`–`0x100264e4`, `0x100271f3`–`0x1002721e`). Above that boundary the native partition may reorder ties. Surviving weights eventually become binary32 candidate scores in the caller's shared merge (`0x1003b399`–`0x1003b3a2`).

The [short-batch replay](word-completion.ts) receives decoded text and encoded key bytes from authored fixtures. It models the retained rows and final visible order through the insertion-sort boundary. The existing [ranking replay](ranking-replay.ts) covers the later merge and protects learned prefix rows during tail trimming.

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
bun test tests/unit/word-completion.test.ts
```
