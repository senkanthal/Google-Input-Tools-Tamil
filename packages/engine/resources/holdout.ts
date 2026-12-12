export const holdout: readonly {
  roman: string;
  expected: readonly string[];
  group: string;
}[] = [
  { roman: 'paal', expected: ['பால்'], group: 'long vowel' },
  { roman: 'pal', expected: ['பல்'], group: 'short vowel' },
  { roman: 'mazhai', expected: ['மழை'], group: 'common' },
  { roman: 'meen', expected: ['மீன்'], group: 'common' },
  { roman: 'aththu', expected: ['அத்து'], group: 'doubling' },
  { roman: 'akilaa', expected: ['அகிலா'], group: 'personal name' },
  { roman: 'thirukONamalai', expected: ['திருகோணமலை'], group: 'Sri Lanka' },
  { roman: 'madurai', expected: ['மதுரை'], group: 'India' },
  { roman: 'minnanjal', expected: ['மின்னஞ்சல்'], group: 'technical' },
  { roman: 'raedioo', expected: ['ரேடியோ'], group: 'borrowed' },
  { roman: 'uLLam', expected: ['உள்ளம்'], group: 'ambiguous consonant' },
  { roman: 'anRu', expected: ['அன்று'], group: 'alternative spelling' },
  { roman: 'nuthal', expected: ['நுதல்'], group: 'rare' },
  { roman: 'puthiya malar', expected: ['புதிய மலர்'], group: 'multi-word' },
  { roman: 'தமிழ், isai 2026', expected: ['தமிழ், இசை 2026'], group: 'mixed' },
];
