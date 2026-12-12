# Open research questions

1. What training process produced the integer payloads in the word dictionary? The static trace establishes separate uses in prefix completion and statistical ML reweighting.
2. Which model paths beyond the verified user-dictionary backend use the DATrie routines?
3. Which additional schemes can share the installed discovery directory, and how does directory enumeration order vary across installations? How are the remaining input-token flags populated?
4. How does dictionary recovery behave across concurrent IME contexts or interrupted shutdowns? Which real inputs exercise the [verified tie and score-store rules](native/RANKING-DETAILS.md), and what x87 control word does Windows supply to a running decoder thread? The [host trace](native/X87-HOST.md) identifies a 53-bit setting on the initial thread and a separate direct worker startup.
5. Where else does the binary use the segment types? The [non-ASCII case trace](native/NON-ASCII-CASE.md) covers the statistical worker's UTF-8 lowercase path before segment search and Soundex.
6. Does Authenticode validation succeed against current trust stores and timestamp policy? The PE certificate table establishes presence only.
7. How should the authored engine cover regional spellings, productive Sandhi, proper names, non-ASCII Roman input and the complete ITRANS grammar?
8. Does a native-written populated user dictionary decode and re-encode byte-for-byte? The [DATrie format](native/DATRIE-FORMAT.md) and [envelope](native/DATRIE-ENVELOPE.md) traces verify framing, initialized empty state and populated records with authored fixtures.
9. Which real completion inputs produce more than 32 distinct decoded targets after per-seed selection? The [completion trace](native/WORD-COMPLETION.md) replays the verified short-batch ordering, while larger native partitions can permute equal scores.
