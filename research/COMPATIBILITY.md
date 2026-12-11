# Compatibility

| Capability                                          | Current implementation                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------- |
| Offline Tamil transliteration                       | Independent rules and weighted search                                  |
| ITRANS                                              | Independently authored, case-sensitive subset                          |
| Dynamic decoding of the six Protobuf models         | CLI and browser-local inspection with recovered descriptors            |
| Lookup and segment record exploration               | Native-byte inspection, statistics and browser-local search            |
| Dictionary header and block index                   | Verified for supplied dictionary                                       |
| Exact lookup, prefix lookup and ordinal enumeration | Verified for the supplied word dictionary                              |
| Legacy model scoring and Google candidate ordering  | One dictionary completion branch traced. End-to-end order remains open |
| Native legacy execution                             | Reserved for authorized isolated VM work                               |
| Optional undocumented web API                       | No integration                                                         |

The final evaluation corpus measures authored linguistic references. It cannot establish agreement with the Google desktop implementation.
