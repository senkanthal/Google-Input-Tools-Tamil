# x87 state in the Tamil decoder plugin

These addresses apply to the [pinned PE32 plugin](README.md). The DLL entry point and dispatch paths establish where the plugin uses the current thread's x87 state. Live control-word values were outside this static investigation.

## Startup and dispatch

| Site                                       | Evidence                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0x1010f457` → `0x1010f361`                | The PE entry point forwards process and thread attach events to the CRT dispatcher. The PE TLS directory RVA is zero. The optional raw attach callback at `0x1014061c` is zero in the supplied image.                                                                                                                                                                              |
| `0x1010f26d` → `0x10110f04` → `0x1011a2df` | Process attach supplies argument zero. The indirect callback pointer at `0x101414d8` resolves to `0x1011a2df`. That callback installs CRT conversion function pointers through `0x1011a27f`, skips its precision-control branch on zero, and executes `FNCLEX`. This clears x87 exception flags and leaves the precision and rounding fields intact.                               |
| `0x1010f2ec`–`0x1010f33c`                  | Thread attach initializes CRT thread-local storage and records the thread ID. The plugin's own attach handler at `0x10001020` returns success for thread attach. The examined thread-attach path performs no x87 control-word write.                                                                                                                                               |
| `0x1010a310` → `0x1010a2e0`                | The plugin's `CreateThread` wrapper passes a small delegate record. Its entry point optionally frees the record, then invokes the delegate's virtual slot `+4` directly without loading an x87 control word. This is a generic plugin thread helper.                                                                                                                               |
| `0x100ac770` → `0x100ac8ed` → `0x100a5290` | The RTTI-identified Tamil component vtable at `0x101d0254` dispatches the IPC message to the active context. Message type `0x61` selects the key-event branch `0x100a53d8`, which calls `0x100a73a0` on the same thread. [Pinned IPC declaration](https://github.com/google/google-input-tools/blob/fc9f11d80d957560f7accf85a5fc27dd23625f70/client/ipc/message_types_decl.h#L681) |
| `0x100a744c` → `0x100a8b50` → `0x100a9240` | The accepted ordinary key event reaches composition and decoder selection directly. The selected decoder is invoked synchronously at `0x100a9744`. This path uses the component callback's thread and adds no decoder-specific x87 initialization or ranking worker handoff. [Decoder modes](MODES.md) · [Candidate presentation](PRESENTATION.md)                                 |

The untaken startup branch at `0x1011a2ef` calls `0x10123958`, which requests Microsoft control flags `new=0x10000`, `mask=0x30000`. The translation at `0x101263e4`–`0x101263fc` maps that request to native precision bits `0x0200` (53-bit precision). The mask selects precision only. This helper demonstrates a way the CRT can change precision, while the DLL process-attach call supplies the argument that bypasses it. The host's own startup and the control word at dispatch are separate from the plugin's attach behavior.

## Other control-word writes

A linear instruction scan of the plugin's file-backed `.text` identified the following families. The disassembler can interpret embedded data as instructions, so the listed sites are backed by local control flow.

| Site                                                     | Effect and scope                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0x100e1e6a`–`0x100e1e8e`, `0x100e37bc`–`0x100e37dc`     | DATrie or packed-table capacity growth multiplies by binary64 `1.25` under the incoming control word. Each routine saves that word, sets rounding bits `0x0c00` for `FISTP`, and restores the saved word. Precision selection stays intact and the new rounding applies to the integer conversion only. [DATrie format](DATRIE-FORMAT.md)                                                                          |
| `0x101264ab`, `0x101267de`                               | The CRT has a translated control setter and a raw masked control setter. The translated helper's direct wrapper at `0x1012593f` is reached from the conditional startup helper above. The raw setter's direct call at `0x10128e01` is in CRT math exception handling.                                                                                                                                              |
| `0x1012757d`–`0x10127591`, `0x10128725`                  | A CRT power routine can temporarily load a word synthesized as `(saved & 0x0300) \| 0x007f`. It preserves precision and selects nearest rounding. The return and exceptional paths include restoring writes, for example at `0x101287b6`. Plugin calls through `0x10127520` are at `0x100190aa`, `0x100191f0`, `0x10019929`, and `0x10019a60`. The traced statistical ML score loop has its own inline arithmetic. |
| `0x1012768d` / `0x10127699`, `0x101284b9` / `0x101284c4` | CRT math paths contain paired `FNSAVE` and `FRSTOR`, plus temporary `FLDCW` writes in exception-handling paths. These pairs save and restore the floating-point environment around helper work.                                                                                                                                                                                                                    |

The [ML ranking arithmetic](RANKING-DETAILS.md#arithmetic-and-storage-boundaries) uses x87 operations and explicit binary32 stores, with control bits supplied by the calling thread on the traced path. Synthetic tests can distinguish outcomes under a chosen precision and rounding configuration. Establishing the live settings of a particular installation would require observing its thread state.

## Reproduce locally

Use the [native analysis setup](README.md#reproduce-locally). These commands disassemble files as data.

```powershell
bun run cli inspect GoogleInputTools/t13n_ime_plugin.dll --offset 60 --limit 4
bun run cli inspect GoogleInputTools/t13n_ime_plugin.dll --offset 312 --limit 4
bun run cli inspect GoogleInputTools/t13n_ime_plugin.dll --offset 464 --limit 8
bun run research:native disasm 0x1010f457 33
bun run research:native disasm 0x1010f361 241
bun run research:native disasm 0x1010f1fd 351
bun run research:native disasm 0x10110f04 151
bun run research:native words 0x101414d8 1
bun run research:native disasm 0x1011a2df 26
bun run research:native disasm 0x10123958 40
bun run research:native disasm 0x1012637d 151
bun run research:native disasm 0x1010a2e0 133
bun run research:native disasm 0x100ac770 466
bun run research:native disasm 0x100a5290 435
bun run research:native words 0x100a5514 1
bun run research:native disasm 0x100a73a0 190
bun run research:native disasm 0x100e1e60 53
bun run research:native disasm 0x100e37a4 60
bun run research:native callers 0x10127520
```
