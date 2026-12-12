# Native DATrie cell mutation

Preferred virtual addresses refer to the [pinned x86 plugin](README.md). The cell routines operate on the double-array trie component. Its terminals carry the packed range for the separate record index. [DATrie layout](DATRIE-FORMAT.md)

## Write and collision handling

1. `0x100dcc70` checks the source against the current literal alphabet. It writes a range payload through `0x100e10a0` after adding or relocating the source's index range. The trie routine follows each literal byte from root cell 1, including the separate byte-zero terminal edge (`0x100e10f2`–`0x100e11a5`). It grows the cell extent at `0x100e1131` if the destination is beyond the existing extent. Growth at `0x100e1de0` extends the logical extent by 256 cells and appends the new cells to the ascending free chain (`0x100e1e4a`, `0x100e1f8a`–`0x100e1fbb`).
2. At each missing edge the trie calls `0x100e25d0`. If the destination is already free, `0x100e2701`–`0x100e2728` reconnects its two neighbors and sets the destination's check to the parent. For a new interior child, `0x100e1213` chooses a base for the next input byte and stores it at `0x100e1222`. At the terminal, `0x100e124a` increments the distinct-source count only when the walk created a missing edge. `0x100e1252` writes the supplied range payload, also allowing an existing terminal to update its payload without changing the count.
3. If the missing edge's destination has another parent, the resolver lists the outgoing labels of both parents in serialized alphabet order through `0x100e1980`. It keeps the root base fixed. For nonroot parents, it moves the insertion parent's children only when its child count plus the new edge is strictly below the competing parent's count. The competing parent's children move on equality (`0x100e267b`–`0x100e268c`). The base search at `0x100e1fe0` walks the free chain in ascending cell order, subtracts an anchor label to derive a positive candidate base, and tests the remaining labels at that base (`0x100e2009`, `0x100e2170`–`0x100e2199`, `0x100e2425`). The anchor is the proposed new label when moving the insertion parent's children, or the last owned label when moving the competing parent's children (`0x100e268e`–`0x100e269b`, `0x100e26c7`–`0x100e26d8`).
4. Before checking the remaining labels, the base search requires `base + 256` to be strictly below `extent − 1`. It grows by 256 cells until this holds (`0x100e20d8`–`0x100e20e8`, `0x100e21ad`–`0x100e21bd`). This reserves room even when the requested labels already fit. An empty free chain also triggers growth (`0x100e201c`).
5. `0x100e2430` unlinks each destination from the free list, copies the child to its new cell, and changes the child's descendants' check fields where they still name the old cell (`0x100e24c4`–`0x100e2523`). It reinserts the retired child cell into the ascending free list (`0x100e252c`–`0x100e255d`), then updates the moved parent's base (`0x100e2587`). If the original insertion node itself moved, the caller uses its new index to compute the destination (`0x100e2523`, `0x100e26b4`–`0x100e26c3`).

## Deletion and free cells

- The pair deletion slot in `DATrieBasedDictionary` is `+0x1c` (`0x100dd070`). It resolves the existing source and matching target and removes the index slot via `0x100e3dc0`. When that leaves a nonempty range, it rewrites the terminal's range payload through `0x100e10a0`. When the range becomes empty, it removes the source key through `0x100e15c0`. The source-wide deletion slot `+0x20` (`0x100dd160`) removes the trie key and then frees the entire index range at `0x100e5040`.
- `0x100e15c0` checks the entire byte path and terminal before changing the trie (`0x100e1646`–`0x100e1698`). A successful deletion releases the terminal and decrements the distinct-key count at `0x100e1700`. It visits ancestors from the former terminal's parent toward root. `0x100e1900` counts remaining valid children. The pruning loop stops at a parent with any child or at root cell 1 (`0x100e1710`–`0x100e176a`). A deleted key such as `ka` can therefore leave the path to `kan` intact.
- Releasing a cell scans backward to the nearest free predecessor, then splices the released cell between that predecessor and its recorded successor. The new slot uses negated previous and next indices, and zero refers to the free-list sentinel in cell 0 (`0x100e16b3`–`0x100e16ee`, `0x100e1726`–`0x100e1763`). This preserves ascending order even when the trie branch was allocated or relocated out of lexical order.

## Reachable interfaces

The `UserDictionary` vtable exposes deleting one source/target pair at slot `+0x28` (`0x100d7f90`) and deleting all targets for a source at slot `+0x2c` (`0x100d7f50`). Both delegate to the backend slots above and update the in-memory modification timestamp on success. The count-setting slot `+0x1c` (`0x100d7b80`) delegates to pair deletion when the supplied count is zero (`0x100d7bb9`–`0x100d7bcf`). The traced TSV import instead calls slot `+0x24` at `0x100b51e3`, the insert-or-add operation. The shipped menu evidence identifies enable, import and export actions. A direct UI action calling a deletion slot remains unverified. [Persistence trace](HISTORY-PERSISTENCE.md)

The [cell replay](user-datrie-cells.ts) models insertion, collision relocation, logical extent growth, removal and reuse on valid authored components. The [synthetic tests](../../tests/unit/user-datrie-cells.test.ts) inspect relocated parent and child links, retained terminals, and the reciprocal free-chain links. They exercise both direct growth at the extent and growth triggered by the base search's lookahead. The replay models serialized cells and omits the native backing buffer's capacity and allocation-failure paths.

## Reproduce locally

Use the [static analysis setup](README.md#reproduce-locally).

```powershell
bun run research:native rtti DATrieBasedDictionary
bun run research:native rtti 'UserDictionary@'
bun run research:native disasm 0x100e10a0 448
bun run research:native disasm 0x100e1de0 510
bun run research:native disasm 0x100e1fe0 1090
bun run research:native disasm 0x100e2430 395
bun run research:native disasm 0x100e25d0 380
bun run research:native disasm 0x100e15c0 550
bun run research:native disasm 0x100dd070 250
bun run research:native disasm 0x100dd160 135
bun run research:native disasm 0x100d7b80 87
bun run research:native disasm 0x100d7f50 127
bun run research:native disasm 0x100b51c9 43
bun test tests/unit/user-datrie-cells.test.ts
```
