# Experiments

## senkanthal-static-1

1. Run `bun run cli report`. It inventories original files and stores size, SHA-256, leading bytes, format, PE directories and sections where applicable, entropy, printable string count, decoded models and statistical results in an ignored local report.
2. Run `bun run cli native descriptors` to match each descriptor byte length and VA against adjacent x86 push immediates. The file-name-only control is tested separately.
3. Run `bun run cli dictionary inspect` to verify dictionary offsets and block starts. Using a base 68 bytes later puts the final offset at EOF and fails the zero-byte invariant. The tested offset convention is relative to 870,189. Run `bun run cli dictionary validate` to traverse all records and verify their order, integer fields and block boundaries.
4. Run `bun run cli model stats`. Segment lengths span 1–6 source code points and 1–12 target code points. The table includes 14,973 repeat-source records and 5,202 records with no target candidates. Of all records, 60,464 have candidate weights that sum to 1 within 0.00001. The three `ka` records are at offsets 457,494, 1,638,710, and 2,339,713.
5. Run `bun run research:models` to profile alphabet coverage, Unicode normalization, Soundex class overlap and segment probabilities. Its JSON output is private. [Model profiling evidence](models/README.md)

## Optional Ghidra

Use an existing Ghidra installation and set `GHIDRA_HOME`. To import for analysis into the ignored workspace area from PowerShell:

```powershell
& (Join-Path $env:GHIDRA_HOME 'support/analyzeHeadless.bat') (Resolve-Path research/local).Path TamilStatic -import (Resolve-Path GoogleInputTamil/GoogleInputTools/t13n_ime_plugin.dll).Path -analysisTimeoutPerFile 600
```

The host had no detected Ghidra or Java. This command was not run. The next experiment should map the size/address sites to their registration calls and follow file-opening references toward dictionary block readers. The native executable remains inert throughout static import.

## Independent evaluation

Run `bun run cli benchmark --strategy weighted --repeats 20`. This compares top candidates with an authored holdout set and collects 300 latency samples after a first call. The weighted baseline reached 11/15 top-1 and 12/15 top-5 in the initial run. The corpus supports smoke comparison and gives limited evidence about general linguistic accuracy.
