# Senkanthal Tamil Transliteration

Type Roman Tamil and get Tamil script. This independent project does not translate between languages and is not an official Google product.

The typing app, HTTP API, CLI transliteration, and Playground examples work without external models. The public decoder uses Senkanthal’s experimental weighted spelling rules and small authored lexicon. There is no integrated IndicXlit model and no fallback to Google assets. Expect spelling and ranking errors, especially for names and vowel length.

**Release status** — v0.1.0 awaits owner approval of a project license. See [third-party assets](THIRD_PARTY.md).

## Run locally

With Bun 1.4.5 and Node.js 24 installed:

```sh
bun install --frozen-lockfile
bun run cli transliterate vanakkam --explain
bun run cli compare "puthiya malar"
bun run dev
```

Open [the typing app](http://127.0.0.1:3000/) or [the research Playground](http://127.0.0.1:3000/playground). Typing runs in the browser after a 180 ms pause. Tab to a spelling and press Enter or Space to choose it. Choices remain attached to the same word at the same position. Clipboard access requires localhost or HTTPS.

For local Native ML typing, follow the [private build instructions](resources/tamil-native-ml/README.md). Both pages default to Native ML in that build. It processes lowercase ASCII words up to 32 letters and leaves unsupported words unchanged. The HTTP API stays on public rules. Never distribute the private build.

For production verification use a clean checkout without private assets or Native ML environment flags.

```sh
bun run check
bun run build
bunx playwright install chromium
bun run test:e2e
bun run start
```

## HTTP API

The same Next.js server handles POST requests. In another terminal run

```sh
curl -X POST http://127.0.0.1:3000/api/v1/transliterate \
  -H 'Content-Type: application/json' \
  -d '{"text":"enna!","limit":2}'
```

Send a UTF-8 JSON object of at most 8192 bytes with only these fields.

- Required `text` is a string of 0–512 UTF-16 code units.
- Optional `limit` is an integer from 1 through 10, default 5.

A 200 response contains the first-ranked spelling for each ASCII letter run in `text`. Other characters pass through unchanged. Each token includes its original spelling, zero-based UTF-16 input offset and up to `limit` spellings in rank order.

```json
{
  "decoder": "experimental-weighted-rules",
  "text": "எண!",
  "tokens": [{ "source": "enna", "start": 0, "candidates": ["எண", "என்ன"] }]
}
```

POST errors have the shape `{"error":{"code":"invalid_request"}}`. Codes are `unsupported_media_type` (415, expected application/json), `body_too_large` (413), `invalid_json` (400, unreadable body, UTF-8 or JSON), and `invalid_request` (400, schema violation).

The handler does not store or log text and sends `Cache-Control: no-store`. Before exposing it publicly, enforce per-client rate and concurrency limits, body limits and timeouts at the proxy. Disable body capture in access logs, tracing and error reporting.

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
