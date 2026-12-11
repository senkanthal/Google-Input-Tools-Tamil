# Native decoder evidence

These addresses belong to the x86 PE32 `GoogleInputTools/t13n_ime_plugin.dll` with SHA-256 `fbbbe82cec3490e41e5b2024dddede0fc5ea8272c0c195378149385448d3ae83`. Addresses are preferred-image virtual addresses at base `0x10000000`. Subtract the base to get an RVA. The commands read the DLL as data and the legacy binary is never loaded or executed.

## Descriptor registration

Each call below pushes the exact byte size and address of a descriptor, sets a per-descriptor byte guard, calls `0x10056e70`, and removes the two arguments. Every descriptor address operand is independently backed by a PE `HIGHLOW` relocation. The common target has an error path that points to the original Protobuf `descriptor.cc` source-path literal. Successful `FileDescriptorProto` parses independently confirm the names and payload lengths.

| Descriptor                            | DLL offset | Size (bytes) | Registration call site |
| ------------------------------------- | ---------: | -----------: | ---------------------: |
| `ruleset.proto`                       |  1,863,376 |          209 |           `0x10028155` |
| `block_rule.proto`                    |  1,866,568 |          274 |           `0x1003e9a5` |
| `alphabet.proto`                      |  1,867,320 |        1,297 |           `0x10044d75` |
| `segment_mappings.proto`              |  1,869,368 |          604 |           `0x1004a1f5` |
| `soundex_rule.proto`                  |  1,870,448 |          420 |           `0x1004d625` |
| `google/protobuf/descriptor.proto`    |  1,883,928 |        3,940 |           `0x1007a1f6` |
| `language_pack.proto`                 |  1,893,480 |          696 |           `0x1009fcf5` |
| `ime/goopy/ipc/protos/ipc.protodevel` |  1,896,520 |        6,935 |           `0x100bd456` |
| `user_dictionary_entry.proto`         |  1,908,800 |          175 |           `0x100d9535` |

## Lookup dictionary schema

The `t13n.model.lookup_dictionary` branch calls `0x1000f710` at `0x1001020e`. It builds an RTTI-identified `LookupDictionary` member callback, whose target `0x100149a0` calls `0x100231c0` at `0x10014a71`. The callee writes vtable `0x101c8854` into a stack object at `0x1002322b`. RTTI identifies that vtable as `T13NRuleSetProto`. The call at `0x10023275` parses the mapped bytes and the successful path iterates the parsed records at `0x10023320`. It reads the weight as a 32-bit float at record offset `+0x10`. This verifies the lookup model's native message type. The final interpretation of the float values remains open.

## Indexed word dictionary

The `t13n.model.word_dictionary` branch calls `0x1000f630` at `0x100101c6`. That function builds a callback with vtable `0x101c815c` and stores member target `0x10014870` at `0x1000f69f`. MSVC RTTI associates the vtable with a `DataManager` member callback returning `WordDictionaryReader`.

| Address                     | Verified observation                                                                                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x100148bd`                | Obtains the mapped data object.                                                                                                                                                                                                                                                             |
| `0x10014956` → `0x10024b70` | Passes the mapped data object to the reader initializer, which obtains its extent and start and calls `0x10024be0`.                                                                                                                                                                         |
| `0x10024c02` → `0x100434d0` | Parses the token table and returns the number of bytes consumed. The token count and token byte lengths use the unsigned 32-bit varint decoder at `0x1001ea70`, with single-byte fast paths.                                                                                                |
| `0x10024c5d`–`0x10024c88`   | Advances by the consumed token-table length. It checks that the remaining buffer and the declared size both cover the 20-byte header, bounds the declared size, and sets in-place pointers to the block-offset array at `header + 20` and its data base at `header + 20 + 4 × block count`. |
| `0x100336d9`–`0x10033784`   | Decodes shared-prefix and suffix byte counts. Keeps the prefix of the previous key and copies the suffix bytes into the reconstructed key.                                                                                                                                                  |
| `0x10033784`–`0x100337bf`   | Uses a varint payload length when the signed header word at `header + 16` is `-1`. Otherwise uses the header word as a fixed length. Keeps payload-start and next-record pointers.                                                                                                          |

The native DLL also contains a `DATrieBasedDictionary` vtable at `0x101d3aa0`. Its `datrie_based_dictionary.cc` and `da_trie.cc` literals have independent relocation-backed code references. The verified word-model loader uses the in-place index described above. No connection from that loading path to the DATrie routines has been established.

## Dictionary candidate ranking

The code that references `decoder_base.cc` calls `0x10024d40` at `0x1003b0d0`. That routine calls the word-dictionary prefix-completion routine at `0x10025440`. The latter encodes the query using the token table, seeks it in the index, checks that each result still has the encoded prefix, and steps the iterator at `0x100336a0`.

- `0x1002561f`–`0x10025648` reads one unsigned varint from the payload pointer returned by the iterator. The parser reconstructs the integer as a 32-bit bit pattern.
- `0x1002564b`–`0x10025668` treats that value as signed for division. When the reader's flag byte is set and the difference `encoded candidate key byte length − (input string byte length + 4)` is positive, this branch divides the integer by that difference squared. The word reader constructed at `0x10014941` sets this flag. The arithmetic uses the native byte lengths from the two string objects.
- `0x1002567e` and `0x100262a3` put the result in a candidate record. Once the bounded selection is full, `0x10026195`–`0x100261b9` admits a replacement when its integer is greater in a signed comparison. Equal integers go through a separate string comparison.

This branch uses the integer as a candidate-ranking value. Its training-time origin, the numeric meaning of the stored values, and the complete scoring model across decoder modes remain unknown.

## Reproduce locally

The PE relocation and RTTI modes run with the repository's Bun dependencies. The instruction modes also use the [iced-x86 1.21.0 JavaScript/WASM distribution](https://www.npmjs.com/package/iced-x86/v/1.21.0) as an optional analysis tool. To reproduce the local setup in PowerShell, unpack it into the ignored research directory.

```powershell
$nativeTools = 'research/local/native'
New-Item -ItemType Directory -Force "$nativeTools/iced-x86" | Out-Null
$archive = "$nativeTools/iced-x86-1.21.0.tgz"
Invoke-WebRequest -Uri 'https://registry.npmjs.org/iced-x86/-/iced-x86-1.21.0.tgz' -OutFile $archive
if ((Get-FileHash -Algorithm SHA256 $archive).Hash -ne '88ABC8FA5A1AEB0FC0E13B43689410E5E12474CBA0392D38B1928636BA56E7E6') {
  throw 'Unexpected iced-x86 archive checksum'
}
tar -xzf $archive -C "$nativeTools/iced-x86" --strip-components 1
```

```powershell
bun research/native/trace.mts descriptors
bun research/native/trace.mts callers 0x10056e70
bun research/native/trace.mts xref descriptor.cc
bun research/native/trace.mts rtti LookupDictionary
bun research/native/trace.mts rtti 'T13NRuleSetProto@'
bun research/native/trace.mts disasm 0x1000f710 160
bun research/native/trace.mts disasm 0x10014a37 78
bun research/native/trace.mts disasm 0x100231c0 485
bun research/native/trace.mts xref t13n.model.word_dictionary
bun research/native/trace.mts rtti WordDictionaryReader
bun research/native/trace.mts xref trie.cc
bun research/native/trace.mts rtti DATrieBasedDictionary
bun research/native/trace.mts disasm 0x1000f660 105
bun research/native/trace.mts disasm 0x10014870 294
bun research/native/trace.mts disasm 0x10024b70 292
bun research/native/trace.mts disasm 0x100434d0 350
bun research/native/trace.mts disasm 0x100336a0 301
bun research/native/trace.mts callers 0x10024d40
bun research/native/trace.mts disasm 0x10025440 607
bun research/native/trace.mts disasm 0x100260c0 363
```

`xref` reports the address of the relocated operand, which may be inside an instruction. `callers` linearly disassembles `.text` and reports candidate direct branches. Embedded data, padding and indirect calls limit completeness. Treat each match as an anchor and verify instruction boundaries and surrounding control flow. RTTI slot enumeration ends at the first non-relocated slot or non-code target.
