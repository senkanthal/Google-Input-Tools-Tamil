# Soundex input preprocessing

These findings apply to the [native decoder DLL](README.md) and its supplied English source and Tamil target alphabets. They follow the strings into the [Soundex variant matcher](SOUNDEX.md) during [Statistical ML candidate selection](SEGMENT-SEARCH.md#soundex-check).

## Source string

`0x10020ef0` computes the address of the indexed 40-byte input token. The call at `0x10020f77` passes the ML model context and the token's string to `0x1003fe60`. That worker converts the token into a local string at `0x1003feb8`, then passes the same local string to segment expansion at `0x1003ff18`–`0x1003ff2a` and to candidate selection at `0x1003ffd1`–`0x1003ffd8`.

The conversion follows `0x100e8d30` → `0x100e8a20` → `0x100f1fc0`. Its fast ASCII loop at `0x100f1e60` uses the byte table at `0x10155200` and a four-byte shortcut for an unchanged range. The table maps `A`–`Z` to `a`–`z` and leaves other ASCII bytes unchanged. The remainder path at `0x100f2061` uses the state table at `0x101feaec`. The [non-ASCII trace](NON-ASCII-CASE.md) covers the UTF-8 mappings and bytewise repair of malformed input.

Selection saves the converted token pointer at `0x10040133` and passes it to `0x100404f0`. The call at `0x10040590` applies the English source alphabet's canonical rewrite collection. The supplied source collection is empty, so its Soundex input is the converted token. For example, an ASCII token `NG` reaches the matcher as `ng` when matching is requested and the target passes validation.

## Target validation and rewrites

The predicate at `0x100404f0` calls the target alphabet validator at `0x10040549` with the candidate string as it stands after dictionary reweighting. For each stored validator, `0x1002bca0` compares the RE2 return value to the expected match value. The Tamil model stores one validator with `full_match = true` and `match_result = true`. The validator uses the full-match mode argument `2` for that record.

Initialization builds the named character-class and label lists at alphabet offset `+0x184` from the character records. The class-name table is at `0x101fe0e4` and is indexed by the character class at `0x1002b05f`. An explicitly labeled character also contributes to its label's list at `0x1002af36`–`0x1002b041`. The Tamil pulli U+0BCD carries the label `VOWEL_SUPPRESSOR`. At `0x1002b4ba`–`0x1002b908` the loader replaces occurrences of `%NAME%` in the validator with the corresponding bracketed character class. It compiles the expanded expression through `0x10029a90` and appends the compiled validator to the collection at `+0x1ac`.

Only a valid target with Soundex requested reaches the canonical rewrite calls at `0x1004056b` and `0x10040590`. Both use `0x1002bd50`, which selects the respective alphabet's compiled `canonical_patterns` at offset `+0x1bc`. The three Tamil patterns replace all occurrences of U+0BC6 U+0BBE, U+0BC7 U+0BBE, and U+0BC6 U+0BD7 by U+0BCA, U+0BCB, and U+0BCC, respectively. See [target-alphabet rewrites](CANONICAL.md#target-alphabet-rewrites) for the shared rewrite routine. Since validation runs first, these replacements cannot rescue a rejected target for Soundex. For example, the model-derived validator rejects isolated `கொ`, a consonant followed by two vowel signs, and accepts `கொ`, a consonant followed by one vowel sign.

The length guard in `0x10040490` counts the transformed source by UTF-8 character widths up to its terminating zero. It skips variant matching if the Soundexer is absent or the count exceeds 20. The two language keys are `en` and `ta`. The second selection pass calls the same predicate with a zero Soundex flag, so it still validates the candidate and skips the Soundex-only canonical rewrite copies. The [shared merge](CANONICAL.md#target-alphabet-rewrites) can apply target canonical rewrites independently before storing an output.

Dictionary reweighting calls a separate alphabet transform, `0x1002bd70`, at `0x1003fd1d`. That transform uses `normalization_rules` at alphabet offset `+0x1cc`; both supplied alphabets have empty collections. The dictionary reweighting path therefore uses unchanged bytes for this transform. The Soundex path uses `canonical_patterns` at its own call sites.

## Reproduce locally

Use the [native analysis setup](README.md#reproduce-locally). Keep saved disassembly and model output under `research/local/soundex/`.

```powershell
New-Item -ItemType Directory -Force research/local/soundex | Out-Null
bun run cli model show source_alphabet > research/local/soundex/source_alphabet.json
bun run cli model show target_alphabet > research/local/soundex/target_alphabet.json
bun run research:native disasm 0x10020ef0 146
bun run research:native disasm 0x1003fe60 385
bun run research:native disasm 0x100e8d30 33
bun run research:native disasm 0x100e8a20 784
bun run research:native disasm 0x100f1fc0 247
bun run research:native disasm 0x100f1e60 338
bun run research:native words 0x10155200 32
bun run research:native words 0x101feaec 12
bun run research:native disasm 0x100400e0 430
bun run research:native disasm 0x10040490 504
bun run research:native disasm 0x1002af36 272
bun run research:native disasm 0x1002b05b 156
bun run research:native disasm 0x1002b410 1557
bun run research:native disasm 0x1002bca0 235
bun run research:native disasm 0x1003fc80 410
bun run research:native words 0x101fe0e4 9
bun run research:native words 0x101c891c 3
```

To reproduce the two Tamil validator examples, expand the named character
classes from the supplied model and test the expanded expression in
PowerShell. This comparison evaluates the model's expression for two
specific strings.

```powershell
$target = bun run cli model show target_alphabet | ConvertFrom-Json
$descriptors = (bun run cli protobuf recover | ConvertFrom-Json).descriptors.descriptor
$alphabet = $descriptors | Where-Object { $_.name -like '*/alphabet.proto' }
$classes = ($alphabet.messageType | Where-Object name -eq 'Character').enumType.value
$pattern = [regex]::Replace($target.validators[0].regex, '%([A-Z_]+)%', {
  param($match)
  $key = $match.Groups[1].Value
  $class = $classes | Where-Object name -ceq $key
  $characters = $target.character | Where-Object {
    $_.label -ceq $key -or ($class -and $_.characterClass -eq $class.number)
  }
  '[' + (($characters | ForEach-Object { [regex]::Escape($_.ch) }) -join '') + ']'
})
$fullMatch = '\A(?:' + $pattern + ')\z'
[regex]::IsMatch('கொ', $fullMatch)  # False
[regex]::IsMatch('கொ', $fullMatch)  # True
```
