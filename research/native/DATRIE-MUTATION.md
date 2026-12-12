# Native DATrie record and index mutation

These addresses refer to the [pinned Tamil plugin](README.md). The [binary layout](DATRIE-FORMAT.md) describes the three persisted components. Here, a source range is the contiguous set of index slots referenced by its trie terminal. Each active slot contains the offset of a payload in the packed-record component.

## Inserting or updating a pair

`DATrieBasedDictionary` slot `+0x10` points to `0x100dcc70`. The routine validates the input dimensions and source alphabet and looks up the terminal (`0x100dcd08`–`0x100dcd23`). For an existing source it searches its range for the target at `0x100dcd6f`. A duplicate pair takes the update path through `0x100ddca0`. That path changes the stored count/flag word in place and reorders index slots within the source range. [Ordering comparator](HISTORY.md#selection-storage-and-readback-order)

A new pair builds the packed payload at `0x100dcdc3`, appends it via `0x100e2ed0` at `0x100dce28`, and keeps its offset for the index. A new source allocates one index slot via `0x100e3f90` at `0x100dcf4d`. For an existing source `0x100e0060` finds the new pair's position under the record comparator. `0x100e4000` builds a temporary vector of old offsets with the new offset inserted at that position (`0x100e40c0`–`0x100e40f9`). It releases the old index range and coalesces adjacent free space at `0x100e40fc`. If that span can hold the enlarged range, it uses the span's beginning through `0x100e418d`. Otherwise it asks the allocator for a fitting span at `0x100e41b7`. `0x100dcf61`–`0x100dcf6b` writes the selected start and count back to the trie terminal.

## Deleting one pair or an entire source

- Pair deletion at `0x100dd070` looks up the literal source and target, then calls `0x100e3dc0` to remove one index slot. With one row in the range the whole slot is released through `0x100e5040`, and the caller deletes the trie terminal through `0x100e15c0` at `0x100dd111`.
- With multiple rows, deletion normally moves later index entries one slot toward the beginning and releases the final slot (`0x100e3ef6`–`0x100e3f1d`). If the adjacent free span on the left is strictly longer than the one on the right, or the left span exists and the right one does not, it shifts the preceding entries toward the end, releases the first slot, and moves the source range's start one slot higher (`0x100e3e74`–`0x100e3ee1`, `0x100e3f23`–`0x100e3f44`). The two branches preserve the relative order of the surviving offsets. At `0x100dd131` the caller writes the surviving range back to the trie terminal.
- Source deletion at `0x100dd160` removes the trie terminal at `0x100dd1af` and releases the entire index range at `0x100dd1db`. The index release path finds free spans immediately adjacent to the just-released range (`0x100e4ca0`), zeroes the merged slot span and links it back into the free chain (`0x100e4fd2`–`0x100e5019`). Slots `0` and `1` remain reserved.

Both deletion entry points leave the packed payload bytes in place. The save routine hashes and writes the current packed stream at `0x100dd536` and `0x100dd55d`. The load-side cross-check at `0x100dd7d0` verifies the packed stream separately, then checks that active offsets locate records and that source ranges match trie terminals. Its final count comparison is between distinct source ranges and trie terminals (`0x100ddb26`–`0x100ddb3d`). Valid packed payloads with no active offset can therefore remain in serialized dictionaries after deletion. Slot reuse gives later pairs index slots without overwriting those old record bytes.

The separate buffer serialization path can compact the dictionary. The entry points at `0x100dcac0` and `0x100dcb90` both call `0x100dc200`, which enumerates active rows, appends them to fresh packed storage (`0x100dc43f`), updates index offsets and trie terminals, and swaps in the rebuilt components after validation (`0x100dc640`–`0x100dc6bb`). `0x100dcb90` then writes the three components to an output buffer (`0x100dcc16`–`0x100dcc32`). The file-save entry point at `0x100dd500` writes the current components directly.

## Free-slot allocation

The index uses a forward chain of free ranges. `0x100e4810` follows that chain from the reserved head, chooses the first non-head range with enough slots, and returns its predecessor. `0x100e5360` writes the active offsets at the front of the selected range. It removes the free entry when the request consumes the range, or links up the unused suffix (`0x100e5466`–`0x100e54b4`).

If nothing fits, `0x100e48e0` credits the length of a free range that already reaches the logical table end (`0x100e49bd`–`0x100e49d8`). It grows the logical extent by the unmet request rounded up to an even slot count (`0x100e4a76`–`0x100e4a8c`), then releases and coalesces the new tail before allocation. Physical buffer capacity can grow separately. The [synthetic index replay](user-datrie-index.ts) models logical slot placement, preserving the input and treating free slots as `null`. Its tests exercise first fit, range relocation, adjacent reuse, release-side selection on equal span lengths, and growth with a partial free tail. It does not model allocation failure paths or rewrite the serialized forward and backward link words.

## Reproduce locally

Use the [static analysis setup](README.md#reproduce-locally).

```powershell
bun run research:native rtti DATrieBasedDictionary
bun run research:native callers 0x100dc200
bun run research:native disasm 0x100dcac0 420
bun run research:native disasm 0x100dcc70 800
bun run research:native disasm 0x100dd070 390
bun run research:native disasm 0x100e3dc0 461
bun run research:native disasm 0x100e4000 580
bun run research:native disasm 0x100e4810 200
bun run research:native disasm 0x100e48e0 715
bun run research:native disasm 0x100e4ca0 420
bun run research:native disasm 0x100e4e50 490
bun run research:native disasm 0x100e5360 390
bun test tests/unit/user-datrie-index.test.ts
```
