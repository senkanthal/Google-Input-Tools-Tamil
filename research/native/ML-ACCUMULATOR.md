# Native ML accumulator order

The addresses below refer to the [pinned Tamil plugin](README.md). The first ML sort receives candidates in the accumulator's linked-list order. For batches up to 32 rows, the strict score comparator and insertion sort preserve that order among equal normalized scores. Larger batches can permute ties during partitioning. [Ranking details](RANKING-DETAILS.md)

## Buckets and linked list

1. The constructor at `0x1002c170` stores a circular list sentinel at map `+4`, initializes the count at `+8` to zero, reserves 16 bucket pointers, and sets mask `7`, bucket count `8`, and a binary32 maximum load of `1.0` (`0x1002c1b9`–`0x1002c225`). The bucket table holds two list pointers for each occupied bucket, its first and last nodes. Both point to the sentinel for an empty bucket (`0x1002c212`, `0x10041db9`–`0x10041dd8`).
2. `0x10011700` hashes every byte of the length-delimited target key. It starts at `0x811c9dc5`, multiplies by `0x01000193` modulo `2^32`, and XORs the next unsigned byte (`0x10011712`–`0x1001172e`). The hash then clears bit 31, divides by `127773`, and computes `16807 × remainder − 2836 × quotient`, adding `2147483647` if negative (`0x10011730`–`0x1001175a`). That last operation is equivalent to multiplying the masked hash by `16807` modulo `2147483647`. The bucket selection at `0x10041da7`–`0x10041db7` masks the hash by the current mask. The traced constructor and grow path set the mask to `bucketCount − 1` for a power-of-two count.
3. `0x10041d90` scans the target bucket backward from its last node. `0x100083c0` compares unsigned target bytes, then `0x10041e26`–`0x10041e31` orders the shorter key first when one key is the other's prefix. A new key is spliced before the chosen list position (`0x10041e41`–`0x10041e55`, `0x100420a6`–`0x100420f0`). The resulting bucket range is ascending by target bytes. A newly occupied bucket goes at the end of the list, so the order across buckets follows the first node placed in each bucket rather than the numerical bucket index. An exact hit removes the pending duplicate node and returns the original at `0x10041e79`–`0x10041eab`. The contribution caller then updates the existing node's binary32 score at `0x100407df`–`0x10040800`.
4. After a distinct insert, `0x10041fd0` compares the binary32 load ratio against `1.0`. A strictly greater load triggers growth. At ordinary sizes the loop at `0x10042013`–`0x10042023` doubles the bucket count three times, so the ninth key triggers 8 → 64 and the 65th triggers 64 → 512. The loop stops doubling once the count reaches `0x1fffffff`. The grow path resets bucket pointers to the sentinel, publishes the new mask and count, and calls `0x10042100`. That routine saves the original tail and repeatedly feeds the current head through the bucket insertion routine until it has processed that original tail. This redistributes the old list front-to-back into initially empty buckets. Smaller ranges in the new table can group previously separated keys from an old bucket together.

## Handoff to sorting

The extraction loop loads the sentinel's successor at `0x1003fbd6`–`0x1003fbdf` and follows the forward pointer at `0x1003fc52`. It divides each score by the target byte length and copies the key and binary32 score into the candidate vector. The first score sort follows the extraction call at `0x1003ff7d`–`0x1003ff9b`. Equal-score input order therefore depends on the insertion and growth history of this accumulator. Recursive expansion, cached segment maps and pruning determine the sequence reaching it. [Segment search](SEGMENT-SEARCH.md)

The [synthetic replay](ml-accumulator.ts) models normal-sized accumulator maps using caller-supplied stored scores. The [fixtures](../../tests/unit/ml-accumulator.test.ts) isolate finite normal scores and valid UTF-8 target strings. One inserts a ninth distinct key and shows two colliding keys becoming neighbors after growth, while a short sort preserves their new order when every normalized score is equal. This establishes the recovered order for the supplied insertion sequence. Native execution and real-input candidate parity remain unmeasured.

## Reproduce locally

```powershell
bun run research:native disasm 0x1002c170 230
bun run research:native disasm 0x10011700 96
bun run research:native disasm 0x100083c0 114
bun run research:native disasm 0x10041d90 375
bun run research:native disasm 0x10041fd0 171
bun run research:native disasm 0x10042080 202
bun run research:native disasm 0x1003fba0 217
bun test tests/unit/ml-accumulator.test.ts
```
