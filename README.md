# Google-Input-Tools-Tamil

Type `vanakkam` to get **வணக்கம்**. The app converts Roman Tamil to Tamil script without translating the words.

The app, API, CLI and Playground examples work without a language pack. The experimental decoder uses weighted rules and a small dictionary. It can miss names and long vowels. It uses neither IndicXlit nor Google assets.

Independent project, unaffiliated with Google. [MIT License](LICENSE) · [Third-party notices](THIRD_PARTY.md)

## Run locally

Requires Bun 1.4.5 and Node.js 24.

```sh
bun install --frozen-lockfile
bun run cli transliterate vanakkam --explain
bun run cli compare "puthiya malar"
bun run dev
```

Open [the typing app](http://127.0.0.1:3000/) or [the research Playground](http://127.0.0.1:3000/playground). The browser updates the output 180 ms after you stop typing. Tab to a spelling and press Enter or Space to select it. Editing another word keeps your choice if the original word stays in place. Copy requires localhost or HTTPS.

The [private build](resources/tamil-native-ml/README.md) defaults to Native ML on both pages. It leaves words unchanged unless they contain only lowercase ASCII letters and are at most 32 letters long. The API still uses the public rules.

## Verify the public build

Use a clean checkout without private assets or Native ML environment flags.

```sh
bun run check
bun run build
bunx playwright install chromium
bun run test:e2e
bun run start
```

## HTTP API

With the server running, try this request in another terminal.

```sh
curl -X POST http://127.0.0.1:3000/api/v1/transliterate \
  -H 'Content-Type: application/json' \
  -d '{"text":"enna!","limit":2}'
```

Send up to 8,192 bytes of UTF-8 JSON. Only two fields are accepted.

| Field   | Type             | Limits                              |
| ------- | ---------------- | ----------------------------------- |
| `text`  | Required string  | 0–512 UTF-16 code units             |
| `limit` | Optional integer | 1–10 candidates per word, default 5 |

On success (200), `text` uses the top spelling for each run of ASCII letters. Tamil, whitespace, punctuation and all other characters stay unchanged. Each token gives the original word, its zero-based UTF-16 offset and its ranked spellings.

```json
{
  "decoder": "experimental-weighted-rules",
  "text": "எண!",
  "tokens": [{ "source": "enna", "start": 0, "candidates": ["எண", "என்ன"] }]
}
```

Errors use the form `{"error":{"code":"invalid_request"}}`.

| HTTP | Code                     | Cause                                            |
| ---- | ------------------------ | ------------------------------------------------ |
| 400  | `invalid_json`           | Unreadable body, invalid UTF-8 or malformed JSON |
| 400  | `invalid_request`        | Missing, unknown or invalid fields               |
| 413  | `body_too_large`         | Body exceeds 8,192 bytes                         |
| 415  | `unsupported_media_type` | Expected `Content-Type: application/json`        |

The handler does not store or log text and sends `Cache-Control: no-store`. Before exposing it publicly, enforce per-client rate and concurrency limits, body limits and timeouts at the proxy. Disable body capture in access logs, tracing and error reporting.

## Engine resources

The CLI and Playground share the [rules, dictionary, example model and evaluation corpus](packages/engine/resources/). In the Playground, select **Load example model** to try it.

```sh
bun run cli resources example-model --json
bun run cli resources holdout --json
```

Tests use [synthetic fixtures](tests/fixtures/). See [how the data was created](research/LICENSE-AND-PROVENANCE.md).

## Research

Keep the original files read-only in `GoogleInputTamil/`. To use another copy with the same directory structure, set `TAMIL_ASSET_ROOT` or pass `--assets`. Use the research CLI or select files in the Playground. Reports go in `research/local/`.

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

These commands require a local pack and return JSON. ITRANS is case-sensitive.

```sh
bun run cli native ml vanakkam --limit 5 --completions 2
bun run cli native itrans kA
```

The statistical decoder accepts one lowercase ASCII token of up to 32 letters. See the [compatibility scope](research/native/OFFLINE-ML.md) for supported stages, flags, and verification limits.
