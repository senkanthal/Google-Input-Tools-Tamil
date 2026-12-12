# Local Tamil Native ML pack

Place these six files from your local Tamil language pack in this directory:

- `dictionary.raw`
- `lookups_dictionary.bin`
- `segment_mappings.bin`
- `source_alphabet.bin`
- `target_alphabet.bin`
- `soundex_rules.bin`

```sh
bun run build:native-ml
bun run start:native-ml
```

Open [the typing app](http://127.0.0.1:3000/) or [the local workbench](http://127.0.0.1:3000/playground). This build starts both pages in **Native ML** and loads the validated pack over loopback. Manual selection remains available. Installed dependencies are required for building and starting the app.

The opt-in build includes a copy of the pack in `apps/web/.next-native-ml/`. Keep that output local. Git ignores the pack files and this build directory. The standard `bun run build` writes to `apps/web/.next/` and uses manual selection for Native ML.
