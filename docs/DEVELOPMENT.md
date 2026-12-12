# Google-Input-Tools-Tamil: Development and verification

## Workspace

| Path                          | Responsibility                                                    |
| ----------------------------- | ----------------------------------------------------------------- |
| `packages/engine`             | Transliteration rules, dictionary and evaluation corpus           |
| `packages/binary`             | Portable binary, PE, DataPack and Protobuf wire inspection        |
| `packages/google-model`       | Legacy model and descriptor inspection over caller-supplied bytes |
| `scripts`                     | Bun CLI, read-only filesystem boundary and private reports        |
| `apps/web`                    | Next.js typing app, HTTP API, Playground and browser workers      |
| `tests/unit`, `tests/browser` | Bun and Playwright suites with authored fixtures                  |

Use `@senkanthal/*` for workspace packages, `@scripts/*` for root CLI helpers, `@fixtures/*` for reusable test fixtures, and `@/*` for application imports. Use strict TypeScript and TSX. Keep PostCSS settings in `apps/web/package.json` because Next’s Webpack loader skips `.mts` when searching for PostCSS configuration.

## Tooling references

- Linting, formatting, Git hooks and UI components follow `sivothayan.com` and `xo-strategy-game`.
- Workspace layout, import aliases and Bun’s seven-day minimum release age follow `scs-pdn-monorepo`. Other references include `nextjs-template` and `decentralized-university-document-framework`.
- Check-only CI follows `yarlfoss.org`. Bun tests and separate research commands follow `tamilnation/encoding`.

## Verification

```sh
bun install --frozen-lockfile
bun run check
bun run knip
bun run knip:depcheck
bun run build
bunx playwright install chromium
bun run test:e2e
git ls-files -- GoogleInputTamil
git check-ignore -v GoogleInputTamil/GoogleInputTamil/configure.bin
```

Git hooks check staged files and commit messages. To fix files manually, run `bun run lint-staged` for staged changes, `bun run lint:fix` for ESLint or `bun run format` for Prettier. Review any edits from `bun run knip:fix`.

CI runs checks without a pack and never deploys. All packages are private. The two Git commands above should show no tracked assets and an ignore rule for `configure.bin`.

## Optional private research

PowerShell:

```powershell
$env:TAMIL_ASSET_ROOT = 'C:\path\to\GoogleInputTamil'
bun run cli report
```

Cross-platform usage:

```sh
bun run cli model validate --assets ./GoogleInputTamil
bun run cli benchmark --strategy weighted --repeats 20
bun run cli dictionary validate
```

The benchmark disables personalization and measures latency on the holdout corpus with a monotonic clock. It counts normalized Unicode code points for character error and whitespace-separated words for word error. Coverage is the fraction of complete inputs found in the dictionary.

Results include latency percentiles, runtime, CPU, memory and SHA-256 hashes for the engine, evaluator, rules, dictionary and holdout modules.

## Import a model in the Playground

The browser validates JSON files up to 2 MiB with Zod. Provide at least one entry across these lists.

- `mappings` contains `{source, target, probability}`. Probability must be greater than 0 and at most 1.
- `dictionary` contains `{source, target, score}`.
