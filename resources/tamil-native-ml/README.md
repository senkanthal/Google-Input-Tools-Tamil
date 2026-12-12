# Google-Input-Tools-Tamil: Local Tamil Native ML pack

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

The [typing app](http://127.0.0.1:3000/) and [Playground](http://127.0.0.1:3000/playground) load the validated pack from localhost. You can also select files manually in the Playground.

**Keep this build private.** It copies the pack into `apps/web/.next-native-ml/`. Git ignores both the pack and the build directory.

For a public build, run `bun run build`. It writes to `apps/web/.next/` without the pack.
