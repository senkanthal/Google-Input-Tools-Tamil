# License and provenance

The [MIT License](../LICENSE) covers the original Google-Input-Tools-Tamil code, documentation, [engine resources](../packages/engine/resources/) and [test fixtures](../tests/fixtures/).

- The rules, dictionary, evaluation corpus and example model were written for this project. Some common spellings also appear in the Windows pack.
- Tests construct synthetic model and dictionary bytes.
- The project used [Google’s Apache 2.0 repository](DECODER-ARCHITECTURE.md#upstream-reference) as a reference. No upstream code was copied.
- The Playground uses shadcn-style components with Base UI and `cn`.

Keep Windows assets and language packs out of Git, packages and public builds. Write extracted records, strings, descriptors and disassembly to `research/local/`. See [third-party notices](../THIRD_PARTY.md).
