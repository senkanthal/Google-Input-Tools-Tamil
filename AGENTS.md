# Repository instructions

Use Bun and strict TypeScript. Keep the engine portable and independent of the private model. Use `bun run check` and `bun run build` before integrating changes. Keep CI check-only.

Treat the root `GoogleInputTamil/` tree as an immutable research input. Only dedicated research commands may read it. Keep local reports, upstream checkouts, and reverse engineering tool output in `research/local/`. Never run the legacy binaries on the host. Use independently authored tests in public CI.
