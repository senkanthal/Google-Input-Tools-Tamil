# Tamil pack scheme and native loader

The supplied `pack_file_items.manifest` (SHA-256
`eb38f89fe3eb9b0a09d9bc0486e62c00438ba8c08301692028e80d2ea3e610e2`)
declares `schemes/ITRANS_ta.scm` at byte 4759. It specifies the relative
destination directory `schemes`, `NO_CONVERT`, and target name
`ITRANS_ta.scm`. The supplied file is 694 bytes with SHA-256
`47d0a89d88d8f653ba10ac92c725eca9d4b3418a37f65119e3bb41da4c275ab0`.
Its first three bytes are a UTF-8 BOM. The first directives identify
version 1.0, scheme name ITRANS and the `using classes` grammar. Its
mapping expressions use named classes and a `*` substitution marker.

## Native loader

The static call graph in the [pinned plugin image](README.md) establishes
a scheme loading path that takes a path argument and installs compiled
schemes in the DataManager. The caller supplies files found under the
pack's `Schemes` directory. [Default scheme selection](SCHEME-DEFAULT.md)

| Site                                                      | Observation                                                                                                                                                                                                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x1000dc80`                                              | DataManager virtual slot `+0x1c` passes its `+0x298` object into `0x10030880`.                                                                                                                                                                        |
| `0x100308fa`, `0x10030c02`                                | The loader constructs a model key from the relocation-backed prefix `t13n.model.canonical_scheme.`. This is a separate native registration path from the repeated model declarations in Tamil `configure.bin`.                                        |
| `0x10030941`, `0x10030960`, `0x10030a1c` and `0x10030abb` | File helpers process the path. Two branches call `0x1004c900`, which reaches the scheme parser and compiler.                                                                                                                                          |
| `0x10050236` → `0x100d8cb0` → `0x100da9a0`                | The encoding helper recognizes `ef bb bf` at `0x100da9c8`–`0x100da9de`. For encoding result `0x16`, the first jump table selects `0x100d8ce1` and the second selects `0x100d8d0b`, so the text reader receives the input minus the first three bytes. |
| `0x100502fc`, `0x100503cc`                                | The parser checks the first two directives against the image strings `version` and `name`. The comparison has an ASCII case-insensitive path at `0x1011ac50`, which accounts for the uppercase initials in the supplied file.                         |
| `0x10050454`–`0x100504d5`                                 | The parser recognizes the `using` directive and its `classes` argument. Both strings have relocation-backed code references.                                                                                                                          |

These anchors tie the asset's header, encoding and class syntax to the
native parser. The Tamil Protobuf configuration has no active scheme
name. Native discovery and selection use the installed directory and
the `CurrentScheme` setting. The manifest identifies the packaged scheme,
and the installed directory contents remain unobserved. [Canonical transformations](CANONICAL.md) · [Default scheme selection](SCHEME-DEFAULT.md)

## Reproduce

```powershell
bun run cli strings GoogleInputTamil/pack_file_items.manifest --match ITRANS
bun run cli inspect GoogleInputTamil/schemes/ITRANS_ta.scm --limit 60
bun run cli model show configure
bun run research:native rtti DataManager
bun run research:native xref canonical_scheme
bun run research:native xref using
bun run research:native disasm 0x1000dc80 28
bun run research:native disasm 0x10030880 762
bun run research:native disasm 0x100501e0 790
bun run research:native disasm 0x100da9a0 100
bun run research:native disasm 0x100d8cb0 132
bun run research:native words 0x100d8d38 4
bun run research:native words 0x100d8d48 1
bun run research:native words 0x100d8d70 3
bun run research:native words 0x100d8d7c 1
bun run research:native words 0x101ca558 22
bun run research:native disasm 0x1011ac50 100
```
