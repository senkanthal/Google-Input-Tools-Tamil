# Native CurrentScheme persistence

The shipped Windows settings host stores Tamil's active scheme as a `REG_SZ`
value named `com_google_input_tools_t13n_ime_tamil_CurrentScheme` directly under
`HKEY_CURRENT_USER\Software\Google\Google Input Tools`. The value data is the
internal scheme key `t13n.model.canonical_scheme.<full enumerated scheme path>`.
The key is matched against the schemes discovered at activation. Actual users'
registry values and installed scheme paths were outside this static trace.
[Default scheme selection](SCHEME-DEFAULT.md)

Plugin addresses refer to the [pinned x86 plugin](README.md). Handler addresses
refer to the shipped x86 PE32 `GoogleInputTools/GoogleInputHandler.exe` at
preferred image base `0x00400000`, SHA-256
`f4451c331c4b2c4f046d9e5cc5665765b74acbd5d9eddf597bce3d4424aa1a30`.

## Plugin request

- Tamil `configure.bin` gives `componentInfo.componentStringId` as
  `com.google.input_tools.t13n.ime.tamil`. The plugin reads the configuration
  at `0x100a2e20`–`0x100a2ec4`. The protobuf parsers store field 1
  (`componentInfo`) at description offset `+0x08` at `0x100a00bf`–`0x100a0136`,
  and field 1 of that object (`componentStringId`) at its own `+0x08` at
  `0x100a0a75`–`0x100a0adb`. `0x100abab3`–`0x100abac8` follow those two
  fields and initialize the settings object. Its constructor copies the
  component string at `0x100b2045`–`0x100b2061`.
- The string settings table points to `CurrentScheme` at `0x101c3eac`.
  The helper at `0x100b1e60` appends the one-byte `_` literal at
  `0x101d02e0` and then the table entry to the component string. This yields
  the IPC key `com.google.input_tools.t13n.ime.tamil_CurrentScheme`. The write
  path uses this helper at `0x100b2990`, creates a string variable (type `4`)
  at `0x100d70ed`, and submits `SETTINGS_SET_VALUES` (`0x180`) at
  `0x100d6d1a`.
- The settings load routine at `0x100b2310` also builds keys from the same
  table at `0x100b2404`–`0x100b242b`. It requests them together using
  `SETTINGS_GET_VALUES` (`0x181`) via `0x100b256a` and `0x100d6bc7`. For
  the string slots, successful replies reach the in-memory copy at
  `0x100b26f1`.

## Host registry storage

| Handler site                                             | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x401361`–`0x401389`                                    | Startup opens the user registry object, installs the RTTI-identified `SettingsStoreWin` vtable `0x5dcb3c`, stores the registry object at `+0x60`, and registers the settings component through `MultiComponentHost` slot `+0x04`. The component ID is `com.google.ime.goopy.settings-store`, referenced at `0x46313a`.                                                                                                                          |
| `0x40ef0f`–`0x40ef6f`                                    | The registry opener uses `RegOpenCurrentUser` and the UTF-16 path at `0x5d7470`. If `RegOpenCurrentUser` fails, it uses predefined `HKEY_CURRENT_USER` (`0x80000001`). The `0x2011f` access mask combines `KEY_READ`, `KEY_WRITE`, and `KEY_WOW64_64KEY`. The helper reaches `RegCreateKeyExW` at `0x402fd8`.                                                                                                                                   |
| `0x46329e`–`0x4632d8`, `0x463702`, `0x46378e`            | Message `0x180` selects the setter, which normalizes the key and calls the store's slot `+0x24` (`0x45eb50`). The normalizer at `0x4659f0` preserves ASCII letters, digits, `-`, `_`, and `/` and replaces other bytes with `_`. This transforms the component ID's dots in the value name.                                                                                                                                                     |
| `0x45ec2f`–`0x45ec67`, `0x45ee80`–`0x45efdb`, `0x4030e7` | The store writes a changed value. The registry routine converts the normalized name to wide text and calls `RegDeleteValueW` on the existing value. The type-`4` branch converts the string data to wide text and uses the same registry handle, calling `RegSetValueExW` with type `1` (`REG_SZ`) and the byte count including the terminator. The scheme path in the data retains its original characters.                                    |
| `0x46330e`, `0x463bbb`–`0x463bd3`, `0x45ecb0`            | Message `0x181` takes the read handler, which applies the same name normalization and invokes slot `+0x28`. The store uses the memory cache first and calls the registry loader at `0x45f090` on a cache miss. That loader queries the value type and size through `RegQueryValueExW` at `0x45f126`. The `REG_SZ` branch at `0x45f212` reads through the same API at `0x4108b7`, converts the string to UTF-8, and returns a type-`4` variable. |

## Reproduce locally

Use the [static-analysis setup](README.md#reproduce-locally). The plugin is
the default input. The environment variable switches the trace to the handler.
Both binaries are opened as data.

```powershell
$settingsPreviousImage = $env:TAMIL_NATIVE_IMAGE
Remove-Item Env:TAMIL_NATIVE_IMAGE -ErrorAction SilentlyContinue

bun run cli hash GoogleInputTools/GoogleInputHandler.exe
bun run cli model show configure
bun run research:native xref CurrentScheme
bun run research:native words 0x101d02e0 2
bun run research:native words 0x101c3c08 4
bun run research:native disasm 0x100a2df0 220
bun run research:native disasm 0x100a00b5 135
bun run research:native disasm 0x100a0a75 113
bun run research:native disasm 0x100abab3 32
bun run research:native disasm 0x100b1e60 159
bun run research:native disasm 0x100b2043 41
bun run research:native disasm 0x100b2400 110
bun run research:native disasm 0x100b255f 26
bun run research:native disasm 0x100b265f 176
bun run research:native disasm 0x100b2920 150
bun run research:native disasm 0x100d6b70 100
bun run research:native disasm 0x100d6ce0 75
bun run research:native disasm 0x100d7070 220

$env:TAMIL_NATIVE_IMAGE = 'GoogleInputTools/GoogleInputHandler.exe'
bun run research:native rtti SettingsStore
bun run research:native rtti MultiComponentHost
bun run research:native xref com.google.ime.goopy.settings-store
bun run research:native xref-utf16 'Software\Google\Google Input Tools'
bun run research:native imports Reg
bun run research:native words 0x5d6fe0 4
bun run research:native disasm 0x40132e 95
bun run research:native disasm 0x40eeb0 238
bun run research:native disasm 0x402f90 121
bun run research:native disasm 0x463260 197
bun run research:native words 0x463400 5
bun run research:native disasm 0x4636f7 160
bun run research:native disasm 0x463bb3 44
bun run research:native disasm 0x462550 86
bun run research:native disasm 0x4659f0 84
bun run research:native disasm 0x45eb50 352
bun run research:native disasm 0x45ecb0 55
bun run research:native disasm 0x45ee80 500
bun run research:native disasm 0x4030c0 46
bun run research:native disasm 0x45f090 590
bun run research:native words 0x45f3d0 6
bun run research:native disasm 0x410890 64

$env:TAMIL_NATIVE_IMAGE = $settingsPreviousImage
```
