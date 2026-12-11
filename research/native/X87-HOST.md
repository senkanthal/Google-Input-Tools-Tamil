# Windows host and decoder-thread x87 setup

The shipped x86 `GoogleInputTools/GoogleInputHandler.exe` uses the component host's Windows message-queue thread to run the Tamil decoder. The process startup requests 53-bit x87 arithmetic on the initial thread and preserves its rounding direction. The component thread's verified startup calls Windows `CreateThread` and leaves precision and rounding to that thread's incoming state. The Windows-provided control word, system callbacks, and state of any particular running thread were outside this static investigation.

Handler addresses are preferred-image virtual addresses at base `0x00400000`, SHA-256 `f4451c331c4b2c4f046d9e5cc5665765b74acbd5d9eddf597bce3d4424aa1a30`. Plugin addresses refer to the [pinned native DLL](README.md).

## Process startup control word

1. The Handler PE entry point at `0x5496c5` initializes the security cookie and branches to `0x549558`. The process CRT initialization at `0x549640` calls `0x54b124` with `1` before main at `0x54966d` → `0x401240`.
2. `0x54b124` reads the relocation-backed callback pointer at `0x5c83b8`, which points to `0x5546df`. The guarded call at `0x54b144` supplies that `1`. The callback initializes runtime dispatch pointers and calls `0x55e263` when its argument is nonzero. It uses `fnclex` at `0x5546f4` to clear exception status.
3. `0x55e263` calls the control routine at `0x56058f` with output pointer `NULL`, new CRT value `0x10000`, and CRT mask `0x30000`. The routine dispatches to `0x561147`. The mask changes only the CRT precision field. The conversion at `0x561080`–`0x561097` maps `0x10000` to hardware precision bits `0x0200` (`PC=10`, 53 significant bits). The conversion maps the prior rounding direction separately at `0x561192`–`0x5611c0` and restores those bits when building the new word. The `fldcw` at `0x561218` executes when the requested CRT control field differs. Even on the path that writes it, the instruction establishes a precision field, with no replacement rounding direction and no proof of an exact full control-word constant on entry to main.

## Decoder thread provenance

| Handler site                                   | Static evidence                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x401346`, `0x416f10`–`0x416f5a`              | The Handler constructs the RTTI-identified `MultiComponentHost` and stores `1` in its create-thread byte at `+8`. The plugin manager registers with this host at `0x4013de`.                                                                                                                                                        |
| `0x45bcd2` or `0x45bce3`, then `0x45bd32`      | Plugin loading constructs an RTTI-identified `PluginComponentStub` at `0x523eb0`. After successful initialization it submits the stub through the host's AddComponent slot.                                                                                                                                                         |
| `0x417318`–`0x41731e`, `0x416333`–`0x416370`   | AddComponent reads the create-thread byte and calls `0x4162e0`. Its true branch constructs and starts `ThreadMessageQueueRunner` through `0x438790` and `0x438530`.                                                                                                                                                                 |
| `0x43858b`, `0x40e066`–`0x40e079`              | The runner starts `CreateThread` with start address `0x40e020`. This call goes directly through the KERNEL32 import at `0x5c611c`.                                                                                                                                                                                                  |
| `0x40e03d`, `0x4386b0`–`0x43873e`              | The start callback invokes the runner's virtual slot `+4`, mapped to `0x4386b0` by RTTI vtable `0x5db92c`. The routine creates `MessageQueueWin` through `0x416840`, records the current thread ID, and loops on the queue's processing slot. The callback and straight-line runner startup contain no x87 control-word assignment. |
| `0x43d7fb`, `0x43dc72`, `0x43d935`, `0x4169fe` | The queue registers its window procedure at `0x43d8f0`. The loop calls `DispatchMessageW`. The procedure's `WM_USER` arm reaches the `Host@MultiComponentHost` message handler via its secondary vtable, then dispatches an ordinary message through the hosted component's slot `+8`.                                              |
| `0x523ae8`, `0x5241be`                         | After `LoadLibraryW`, the stub resolves `HandleMessage` with `GetProcAddress` and stores it in slot `+0x34`. Stub handler `0x524120` calls that pointer for the serialized message.                                                                                                                                                 |

The plugin exports `HandleMessage` at `0x1010d370`, which jumps to `0x1010d8a0`. It parses the message and calls the registered component's slot `+8` at `0x1010d94a`. For `T13nImeComponent` that slot is `0x100ac770`. Its applicable IPC branch invokes `0x100a5290` at `0x100ac8ed`. The key handler dispatched at `0x100a53dd` runs candidate collection through the [decoder selection path](MODES.md) on that same call stack. This IPC path has no separate scoring thread launch before the ML call.

Neither image has a PE TLS callback directory. The decoder worker uses the OS thread-start API directly, so the Handler's process CRT path above does not itself establish the worker's rounding or precision. A host timed-wait helper at `0x40dfd6` saves the x87 control word, temporarily selects truncation at `0x40dfe3` and `0x40dff1` for an integer timeout conversion, and restores the saved word at `0x40dfff` before calling the wait API. Its temporary setting does not provide a decoder-thread default.

## Reproduce locally

Use the optional disassembler from the [native analysis setup](README.md#reproduce-locally). The commands open both images as data.

```powershell
bun run cli inspect GoogleInputTools/GoogleInputHandler.exe --offset 440 --limit 8
bun run cli inspect GoogleInputTools/t13n_ime_plugin.dll --offset 464 --limit 8
$previousNativeImage = $env:TAMIL_NATIVE_IMAGE
try {
  $env:TAMIL_NATIVE_IMAGE = 'GoogleInputTools/GoogleInputHandler.exe'
  bun run research:native disasm 0x549558 285
  bun run research:native disasm 0x54b124 151
  bun run research:native words 0x5c83b8 1
  bun run research:native disasm 0x5546df 25
  bun run research:native disasm 0x55e263 41
  bun run research:native disasm 0x561147 225
  bun run research:native disasm 0x561019 143
  bun run research:native rtti ThreadMessageQueueRunner
  bun run research:native rtti PluginComponentStub
  bun run research:native imports CreateThread
  bun run research:native disasm 0x416f10 80
  bun run research:native disasm 0x417250 290
  bun run research:native disasm 0x4162e0 151
  bun run research:native disasm 0x438530 138
  bun run research:native disasm 0x40e020 133
  bun run research:native disasm 0x4386b0 158
  bun run research:native disasm 0x43d8f0 77
  bun run research:native disasm 0x4168e0 288
  bun run research:native disasm 0x524120 171
  bun run research:native disasm 0x40dfc0 95
  Remove-Item Env:TAMIL_NATIVE_IMAGE
  bun run research:native rtti T13nImeComponent
  bun run research:native disasm 0x1010d370 5
  bun run research:native disasm 0x1010d8a0 190
} finally {
  $env:TAMIL_NATIVE_IMAGE = $previousNativeImage
}
```
