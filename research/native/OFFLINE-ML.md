# Offline Tamil pack compatibility

Set `TAMIL_ASSET_ROOT` or pass `--assets ROOT` to select an alternate copy of the local Tamil pack. The commands read pack files as data. They need neither the Windows host nor its DLL.

## Statistical mode

`bun run cli native ml TOKEN --limit 5 --completions 2` accepts one lowercase ASCII token of up to 32 letters and emits JSON candidates in merge order. `--completions` defaults to zero and must be smaller than `--limit`.

1. `lookups_dictionary.bin` supplies exact lookup records in file order. `segment_mappings.bin` supplies context-sensitive segment rows when more candidates are needed. `source_alphabet.bin` and `target_alphabet.bin` supply the join boundary classes and the target vowel suppressor. A 100,000-contribution budget bounds segment expansion.
2. The decoder normalizes accumulated scores by target UTF-8 byte length and sorts them. It reweights candidates through exact or prefix queries against `dictionary.raw`, then sorts again. The target alphabet validates candidate text, and `soundex_rules.bin` supplies the class and language rules for first-candidate promotion.
3. The merge applies the target alphabet's canonical rewrites before deduplication. When requested, indexed word completions use up to two assembled candidates as seeds.

[Ranking trace](RANKING.md) · [Accumulator inputs](ML-FEED.md) · [Soundex inputs](SOUNDEX-INPUTS.md) · [Word completions](WORD-COMPLETION.md)

## ITRANS mode

`bun run cli native itrans TOKEN` loads `schemes/ITRANS_ta.scm` directly. It expands class rules and walks the resulting byte trie with case-sensitive input, then applies canonical rewrites from `target_alphabet.bin`. It accepts one token of up to 256 UTF-8 bytes and returns its scheme name and output text. [Canonical trace](CANONICAL.md)

## Verification scope

The CLI regression uses authored pack files. It checks exact precedence, target validation, ordinary and vowel-suppressor joins, dictionary reweighting and completions, Soundex promotion, and ITRANS output. Broader parity requires reference comparisons, input preparation and multi-token handling, scheme selection, and user history. Alphabet expression support is scoped to the syntax and literal replacements in this Tamil pack.
