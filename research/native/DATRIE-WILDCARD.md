# Native DATrie wildcard lookup

The addresses below refer to the [pinned Tamil plugin](README.md). All evidence comes from static disassembly. The [history replay](user-datrie-history.ts) reconstructs the forward result sequence from validated serialized rows.

## Query dispatch and byte matching

`0x100d7a90` requests exact lookup, mode `0`. `0x100dd290` validates the input with `0x100e1430`. A byte passes when it has a nonzero inverse-alphabet ordinal or equals the wildcard value in the trie header at `+4`. This is `0x2a` (`*`) in a fresh backend. Unknown literal bytes fail validation. `0x100dd3e2`–`0x100dd42e` tries the stricter validator `0x100e14b0` and chooses ordinary exact lookup on success. A wildcard that passes only the first validator goes to the RTTI-identified `WildcardIterator` constructor at `0x100dbd40`. Prefix mode `1` requires the strict validator at `0x100dd3ad`–`0x100dd3b8`. It does not expand wildcard bytes. An empty query produces no rows.

`0x100e1a40` uses the single alphabet ordinal for a literal or all nonzero ordinals for a wildcard. For each ordinal it reads the actual byte from the forward table at `+0x14`, checks the trie edge at `base(parent) + byte`, and recurses to the next query byte (`0x100e1ac4`–`0x100e1b37`). Only after the last query byte does it test the separate zero-byte terminal edge (`0x100e1a78`–`0x100e1a96`). Each wildcard therefore consumes exactly one byte. Three adjacent wildcards can match a single three-byte Tamil scalar in a fixture whose alphabet supports that source. They can also match a three-byte ASCII word. The native initialized alphabet restricts source keys to the [traced ASCII set](DATRIE-ENVELOPE.md#empty-initialized-backend).

## Traversal, buffering and candidate order

- `0x100e1a40` searches forward in ascending serialized alphabet ordinals. `0x100e2830` resumes at the most recent wildcard position with a remaining branch. It walks back from the prior terminal and searches each remaining suffix in the same order. Traversal order follows the stored alphabet even when it differs from unsigned byte order.
- A terminal contains a contiguous index range. `0x100de220`–`0x100de289` unpacks the start and count. `0x100de5dd`–`0x100de5f1` appends a result and advances within that range. The next terminal is found with the continuation helper at `0x100de696`. Counts do not re-rank results across source keys.
- The constructor asks for 20 rows at `0x100dbdae`. When the buffer runs out, the forward virtual refill starts from the prior terminal and the next row offset, asks for another 10 at `0x100db715`–`0x100db720`, and keeps a rolling window (`0x100db74d`–`0x100db786`). The public reader at `0x100d85d0` advances until exhaustion. Its 20- and 10-row values are buffer sizes. The separate reverse helper at `0x100dbe40` searches in the opposite direction and is outside the forward ranking replay.
- The shared exact-history assembly copies the iterator results in returned order with score `1.0` and tag `4` (`0x1001e040`–`0x1001e07f`). The [ranking merge](RANKING-DETAILS.md#history-and-the-visible-order) gives earlier rows precedence when transformed texts match. Wildcard-only queries supply no tag-5 prefix batch.

The [authored tests](../../tests/unit/user-datrie-history.test.ts) cover a non-default wildcard, swapped stored ordinals, physical slot order, byte length and exact terminal matching, and 35 rows spanning multiple refills. The replay computes the forward result sequence directly from stored rows. Native loading of the fixture remains unmeasured.

## Reproduce locally

Use the [static analysis setup](README.md#reproduce-locally).

```powershell
bun run research:native rtti WildcardIterator
bun run research:native disasm 0x100dd290 455
bun run research:native disasm 0x100e1430 215
bun run research:native disasm 0x100e1a40 268
bun run research:native disasm 0x100e2830 351
bun run research:native disasm 0x100dbd40 315
bun run research:native disasm 0x100db670 355
bun run research:native disasm 0x100de110 1450
bun run research:native disasm 0x100de5dd 205
bun test tests/unit/user-datrie-history.test.ts
```
