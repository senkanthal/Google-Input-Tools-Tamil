# Research status

| Milestone             | Status                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| M0 · Workspace        | Bun workspaces, linting, formatting, check-only CI and private asset boundaries                                      |
| M1 · Binary research  | Bounded reader, inventory, format detection, PE headers, ASCII strings and Protobuf wire inspector                   |
| M2 · Schema recovery  | Nine embedded descriptors, including seven model research targets. The runtime registry decodes six model files      |
| M3 · Baseline         | Independent deterministic phonetic rules and an ITRANS-style subset                                                  |
| M4 · Weighted decoder | Bounded DAG search, top candidates, dictionary injection and trace. Native ranking is documented separately          |
| M5 · Dictionary       | All 3,479,639 records validated. Exact lookup, prefix search and ordinal enumeration supported                       |
| M6 · Native decoder   | Mode, scheme settings, case mapping, Soundex, ranking, IPC order and persistence traced. Synthetic DATrie round trip |
| M7 · Workbench        | Playground, explanations, comparison, evaluation, local file exploration and findings                                |
| M8 · Evaluation       | Authored 15-case holdout and initial latency baseline                                                                |
| M9 · Release          | Public distribution pending a provenance review and broader linguistic and runtime validation                        |

The host did not run the legacy binaries. Dynamic investigation requires an authorized isolated Windows VM.

The focused investigations cover [dictionary records](dictionary/FORMAT.md), [native loading and ranking](native/README.md), and [model profiles](models/README.md).
