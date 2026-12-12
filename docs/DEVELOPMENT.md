# Development and verification

## Workspace

| Path                          | Responsibility                                                              |
| ----------------------------- | --------------------------------------------------------------------------- |
| `packages/engine`             | Standards-based, synchronous transliteration and authored evaluation corpus |
| `packages/binary`             | Portable binary, PE, DataPack and Protobuf wire inspection                  |
| `packages/google-model`       | Legacy model and descriptor inspection over caller-supplied bytes           |
| `scripts`                     | Bun CLI, read-only filesystem boundary and private reports                  |
| `apps/web`                    | Next.js App Router workbench and bounded browser worker                     |
| `tests/unit`, `tests/browser` | Bun and Playwright suites with authored fixtures                            |

Use `@senkanthal/*` for workspace packages, `@scripts/*` for root CLI helpers, `@fixtures/*` for reusable test fixtures, and `@/*` for application imports. Next.js UI components use TSX. Executable configuration uses TypeScript. The web package declares PostCSS configuration in its manifest because Next's Webpack loader recognizes package metadata and omits `.mts` from its PostCSS configuration search.

## Reference repositories

- `sivothayan.com` and `xo-strategy-game` informed the flat ESLint setup, import sorting, Prettier settings in the manifest, Tailwind formatting, conventional commits, Husky, lint-staged, Knip, Base UI, and the `cn` package.
- `Documents/CSC3213/scs-pdn-monorepo` informed the app/package boundary, separate `.mts` lint-staged configuration, seven-day release age, shared alias conventions, and asset-independent CI.
- `nextjs-template` informed Next App Router configuration and local tooling. `decentralized-university-document-framework` illustrated the multi-app workspace convention. This workspace uses Bun's own orchestration for its single application.
- `yarlfoss.org` informed check-only CI and the consolidated checks. `tamilnation/encoding` informed Bun test usage, strict TypeScript, and isolated model research commands.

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

Repair staged formatting with `bun run lint-staged`. Use `bun run lint:fix` for ESLint fixes and `bun run format` for formatting. Review changes after using `bun run knip:fix`. Git hooks run lint-staged and Conventional Commit validation. CI is check-only.

TypeScript, ESLint, Prettier, Bun test, Playwright, Knip, Next's Webpack watcher and file tracing, and Tailwind's explicit source roots scope out the research files separately. The asset tree sits outside the web package and its served directories. The root and all workspace packages are private.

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

The benchmark runs the small holdout corpus with personalization disabled and measures percentiles using the runtime's monotonic clock. Character error uses normalized Unicode code points, and word error uses whitespace-separated words. CLI results include runtime, CPU, memory, and SHA-256 hashes of the engine, evaluator, rules, lexicon, and holdout modules. Corpus coverage is the fraction of whole inputs present in the authored dictionary.

The playground accepts independent JSON models with a `mappings` list of `{source, target, probability}` entries and a `dictionary` list of `{source, target, score}` entries. Include at least one entry. Probabilities must be above zero and at most one. Imports are capped at 2 MiB and validated with Zod in the browser.
