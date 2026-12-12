# Senkanthal Tamil Transliteration

An offline Roman-to-Tamil engine and a local workbench for studying the legacy Windows Tamil language pack. The engine, CLI transliteration and web playground run with independently authored rules and a small lexicon.

## Run locally

With Bun 1.4.5 and Node.js 24 installed:

```sh
bun install --frozen-lockfile
bun run cli transliterate vanakkam --explain
bun run cli compare "puthiya malar"
bun run dev
```

Open [the local workbench](http://127.0.0.1:3000). The browser can import files for local inspection. The installed local server supplies the app and the browser performs transliteration. There is no installable PWA.

## Authored resources

The engine loads its rules, lexicon, and holdout from [`packages/engine/resources/`](packages/engine/resources/). The Playground's **Load example model** button uses the same independent model as the CLI example command. The CLI and the Evaluation view use the same holdout corpus.

```sh
bun run cli resources example-model --json
bun run cli resources holdout --json
```

Reusable authored binary fixtures live in [`tests/fixtures/`](tests/fixtures/). For their provenance and the private research input boundary, see [License and provenance](research/LICENSE-AND-PROVENANCE.md).

## Research

Original assets are read-only inputs in `GoogleInputTamil/`. Use `TAMIL_ASSET_ROOT` or `--assets` for an alternate copy with the same two inner directories. Files are read by dedicated CLI commands or manually opened through the browser file picker. Local reports go in `research/local/`.

```sh
bun run cli doctor
bun run cli inventory --json
bun run cli protobuf recover
bun run cli native descriptors
bun run cli model validate
bun run cli model stats
bun run cli dictionary inspect
bun run cli dictionary validate
bun run cli dictionary lookup தமிழ்
bun run cli dictionary prefix தமிழ் --limit 5
bun run cli report
```

See [research status](research/STATUS.md), [evidence](research/EVIDENCE.md), [format specifications](research/FORMAT-SPECIFICATIONS.md), and [development and verification](docs/DEVELOPMENT.md).

### Experimental offline compatibility

With a local copy of the Tamil pack, try the statistical decoder or run the pack's case-sensitive ITRANS scheme directly:

```sh
bun run cli native ml vanakkam --limit 5 --completions 2
bun run cli native itrans kA
```

Both commands read local pack data and return JSON. The statistical decoder accepts one lowercase ASCII token of up to 32 letters. See the [compatibility scope](research/native/OFFLINE-ML.md) for supported stages, flags, and verification limits.
