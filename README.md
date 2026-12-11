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
