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

Configuration declares custom-token, lookup, segment, Soundex, both alphabets, user and word dictionary models. The packaged system files were observed. User-path declarations for `macros.bin` and `user_dictionary.bin` remain unverified at runtime. A word-model loading path uses pointers into a front-coded dictionary. One completion branch compares stored integers and applies a squared length-gap penalty under stated conditions. The full scoring call graph remains open. [Native decoder evidence](native/README.md)
