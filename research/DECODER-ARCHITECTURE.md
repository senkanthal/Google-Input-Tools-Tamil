# Decoder architecture

## Senkanthal engine

Roman runs are handled independently while existing Tamil, whitespace, numbers and punctuation are preserved. The deterministic strategies take the longest compatible rule, with a context-sensitive initial Tamil nasal in the phonetic strategy. The weighted strategy builds possible edges over Roman offsets and retains the best bounded set of normalized outputs for each offset. It adds per-edge heuristic scores and log probabilities for supplied weighted mappings. Explicit dictionary and selected user entries are independently scored whole-word paths. The final sort uses descending score and binary lexical tie-breaking.

The model constructor accepts independently supplied mapping and dictionary entries. A trace retains source and target segments, origins and contributions. The scoring model is experimental and the holdout corpus is small. ITRANS coverage and region-sensitive behavior are partial.

## Upstream reference

Google's Apache-licensed upstream repository was examined at commit `fc9f11d80d957560f7accf85a5fc27dd23625f70`.

- `DataLoader` loads JavaScript source/target arrays and constructs tokens. `DataParser` reads encoded mappings, normalizes probabilities and includes Huffman encoding and decoding.
- `TokenDecoder` looks for alternative token sequences. `MLDecoder` combines mapping results with bounded heaps and caches repeated subproblems. `Decoder` shapes top results and optionally passes activity to `UserDecoder`.
- `ta_itrans.js` and `ta_tamil99.js` define keyboard transformations and layouts. The open-source IME decoder primarily handles Pinyin. The Windows client documentation and IPC sources expose component architecture cues.
- The Windows Tamil artifacts use standard Protobuf messages and a separate indexed binary dictionary. Upstream JavaScript model structures do not establish Tamil pack binary compatibility.

[Upstream source at the pinned commit](https://github.com/google/google-input-tools/tree/fc9f11d80d957560f7accf85a5fc27dd23625f70)

## Native implementation

The Tamil pack initializes Canonical, Completion and Statistical ML decoders. The IME selects one based on its completion state and canonical-mode bit. In the statistical path, exact lookup candidates arrive in stored order. The ML generator combines segment scores, sorts, reweights through the word dictionary, sorts again, and selects candidates through alphabet and Soundex checks. The shared merge preserves stage order and suppresses duplicate transformed bytes. A separate prefix-completion branch prioritizes stored integers and can apply a squared length-gap penalty. The IPC publisher sends a page in the order collected by the IME. [Native decoder evidence](native/README.md)

Canonical mode compiles class-expanded scheme rules into a byte trie, emits the deepest reached node's output, then applies target-alphabet rewrites in the shared merge. The component scans a `Schemes` directory and uses the saved `CurrentScheme` identifier when it matches a registered entry, otherwise selecting the first successful entry. The supplied Tamil pack contains a single `.scm` file named `ITRANS_ta.scm`. The Windows host stores the setting under `HKEY_CURRENT_USER`. [Canonical transformations](native/CANONICAL.md) · [Default scheme selection](native/SCHEME-DEFAULT.md) · [Windows scheme settings](native/SCHEME-SETTINGS.md)

The Soundex gate builds positional variants from rule labels and compares class membership masks. The ML worker lowercases source text using the native ASCII and UTF-8 tables before segment search. The selector validates the Tamil target before applying the target's canonical vowel-sign rewrites. [Soundex input preprocessing](native/SOUNDEX-INPUTS.md) · [Non-ASCII lowercasing](native/NON-ASCII-CASE.md) · [Soundex matching](native/SOUNDEX.md)

The pack declares custom-token, lookup, segment, Soundex, source and target alphabet, user and word dictionary models. Exact user hits can precede direct lookup and ML generation. Prefix history enters later and can keep places ahead of built-in completions during tail trimming. The IME destruction path writes a DATrie sidecar, and setup can promote it. An authored populated dictionary round-trips through the recovered layout and fingerprints. Full candidate-order parity remains open. [Ranking details](native/RANKING-DETAILS.md) · [User history](native/HISTORY.md) · [User dictionary persistence](native/HISTORY-PERSISTENCE.md) · [DATrie format](native/DATRIE-FORMAT.md)
