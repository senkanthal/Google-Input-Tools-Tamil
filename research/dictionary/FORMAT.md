# Indexed dictionary record format

For the 28,450,948-byte dictionary with SHA-256
`64e0dd658e9f6020c4f63fa870f50fe647536f9f65a87a4caa0760a90cd19a15`, the
header's item count is the number of key/value records and the stride is the
maximum number of records per block. The 217,477 full blocks contain 16
records each. The final 68-byte block contains 7 records.

The index selects blocks by byte offset. Within each block, reconstruct a
record in this order:

| Field                    | Encoding                                 |
| ------------------------ | ---------------------------------------- |
| Shared key prefix length | Unsigned LEB128, in token IDs            |
| Key suffix length        | Unsigned LEB128, in token IDs            |
| Key suffix               | One byte per zero-based token ID         |
| Payload length           | Unsigned LEB128, in bytes                |
| Payload                  | One unsigned LEB128 integer of that size |

Retain that many token IDs from the preceding key within the block, then
append the suffix. The first record starts with a shared prefix length of
zero. Every later record uses the maximal shared prefix with its predecessor.
The complete keys increase strictly in numeric token order, including across
block boundaries. Decode each token ID through the header table. All 64
tokens in the examined asset are individual Unicode code points.

The encoded key lengths span 1–173 tokens. The longest stored prefix is
172 tokens and the longest stored suffix is 173. The integer payloads span
1–75,305, all in canonical unsigned LEB128. Payload widths of one, two and
three bytes occur 3,135,206, 344,000 and 433 times, respectively. A parser
that treats the lengths as single bytes consumes exactly 217,453 blocks,
while the unsigned LEB128 parser consumes all 217,478 with the expected
record count and no trailing bytes.

This structure supports exact lookup and bounded prefix lookup by binary
search on the first key of each block. Prefix results follow token order.
The portable reader uses the exact code points supplied for a query. In
native static analysis, the word dictionary reader computes pointers into
the offset table and data in the input. The native completion path reads the
payload as an unsigned integer and uses it in ranking, with adjustment in
one branch. Its construction from corpus data and its meaning in other
native ranking paths remain open. [Native decoder evidence](../native/README.md#dictionary-candidate-ranking)

## Reproduction

Run these dedicated local research commands from the repository root:

```powershell
bun run cli dictionary inspect
bun run cli dictionary validate
bun run cli dictionary lookup தமிழ்
bun run cli dictionary prefix வணக் --limit 2
bun run cli dictionary entries --offset 3479632 --limit 7
bun test tests/unit/dictionary-research.test.ts
```

The full validation checks key order, token ID bounds, payload widths, integer
canonicality and exact consumption of each block. The test fixture uses
independently authored entries, including a supplementary Unicode code point,
a partial final block and lengths requiring multiple bytes. An independent
streaming scan of the local asset agreed with the indexed reader on ten
authored Tamil word queries and one absent control.
