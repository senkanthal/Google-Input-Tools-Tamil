'use client';

import {
  type Candidate,
  PersonalDictionary,
  type Strategy,
  TamilEngine,
} from '@senkanthal/engine';
import { evaluate } from '@senkanthal/engine/evaluate';
import { exampleModel } from '@senkanthal/engine/resources';
import { type KeyboardEvent, useId, useRef, useState } from 'react';

import { ResearchPanel } from '@/components/research-panel';
import { ThemeChoice } from '@/components/theme-choice';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Choice } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { localModel, selections } from '@/lib/local-model';
import { bundledNativeMlVersion, useNativeMl } from '@/lib/use-native-ml';

const sections = [
  'Playground',
  'Models',
  'Binary',
  'Dictionary',
  'Compare',
  'Evaluation',
  'Research',
] as const;
const strategies = [
  { value: 'weighted', label: 'Weighted phonetic' },
  { value: 'rules', label: 'Deterministic phonetic' },
  { value: 'itrans', label: 'ITRANS rules' },
] as const;
type PlaygroundStrategy = Strategy | 'native-ml';
const playgroundStrategies: { value: PlaygroundStrategy; label: string }[] = [
  strategies[0],
  strategies[1],
  { value: 'native-ml', label: 'Native ML' },
  strategies[2],
];
const storageKey = 'senkanthal-tamil-selections-v1';
const independent = new TamilEngine();

function Timing({ ms }: { ms?: number }) {
  return (
    <span
      className="muted-text inline-block min-w-20 text-right font-mono text-xs tabular-nums"
      aria-label="Decode time"
    >
      {ms === undefined ? '—' : `${ms.toFixed(2)} ms`}
    </span>
  );
}

function Playground() {
  const memoryId = useId();
  const [input, setInput] = useState('vanakkam');
  const [strategy, setStrategy] = useState<PlaygroundStrategy>(
    bundledNativeMlVersion ? 'native-ml' : 'weighted'
  );
  const [limit, setLimit] = useState(5);
  const [selection, setSelection] = useState(0);
  const [copyStatus, setCopyStatus] = useState('');
  const [remember, setRemember] = useState(false);
  const [personal] = useState(() => new PersonalDictionary());
  const [builtIn] = useState(() => new TamilEngine({ personal }));
  const [custom, setCustom] = useState<{ engine: TamilEngine; name: string }>();
  const [independentCandidates, setCandidates] = useState<readonly Candidate[]>(
    () => independent.transliterate('vanakkam', { explain: true })
  );
  const [ms, setMs] = useState<number>();
  const latest = useRef({ input, limit, remember });
  const importId = useRef(0);
  const isNative = strategy === 'native-ml';
  const native = useNativeMl(input, limit, isNative);
  const decoded =
    native.current?.kind === 'decoded' ? native.current : undefined;
  const candidates: readonly Candidate[] = isNative
    ? (decoded?.rows ?? [])
    : independentCandidates;
  const nativeStatus =
    native.pack.kind === 'invalid'
      ? `Native ML pack unavailable. ${native.pack.error}`
      : native.pack.kind === 'missing'
        ? 'Select the six Tamil pack files to use Native ML.'
        : native.pack.kind === 'loading'
          ? 'Reading the local Tamil pack…'
          : native.current?.kind === 'decode-error'
            ? `Native ML could not decode this input. ${native.current.error}`
            : !decoded
              ? 'Decoding with Native ML…'
              : 'Tamil pack loaded locally.';
  const chosen = candidates[selection];

  function decode(
    nextInput: string,
    nextStrategy = strategy,
    nextLimit = limit,
    nextRemember = remember,
    decoder = custom?.engine ?? builtIn
  ) {
    latest.current = {
      input: nextInput,
      limit: nextLimit,
      remember: nextRemember,
    };
    setSelection(0);
    if (nextStrategy === 'native-ml') return;
    const start = performance.now();
    const ranked = decoder.transliterate(nextInput, {
      strategy: nextStrategy,
      limit: nextLimit,
      explain: true,
      reproducible: !nextRemember,
    });
    setMs(performance.now() - start);
    setCandidates(ranked);
  }

  async function loadModel(file: File) {
    const request = ++importId.current;
    setCopyStatus('');
    try {
      if (file.size > 2 * 1024 * 1024)
        throw new RangeError('Choose a model of 2 MiB or smaller.');
      const imported = localModel.safeParse(JSON.parse(await file.text()));
      if (request !== importId.current) return;
      if (!imported.success)
        throw new Error(imported.error.issues[0]?.message ?? 'Invalid model.');
      const next = {
        engine: new TamilEngine({ ...imported.data, personal }),
        name: file.name,
      };
      setCustom(next);
      setStrategy('weighted');
      const current = latest.current;
      decode(
        current.input,
        'weighted',
        current.limit,
        current.remember,
        next.engine
      );
    } catch (error) {
      if (request !== importId.current) return;
      setCopyStatus(
        error instanceof Error ? error.message : 'Could not open model.'
      );
    }
  }

  function select(index: number) {
    const candidate = candidates[index];
    if (!candidate) return;
    setSelection(index);
    if (remember && strategy === 'weighted' && /^[a-z]+$/i.test(input)) {
      try {
        personal.record(input, candidate.text);
        localStorage.setItem(storageKey, JSON.stringify(personal.export()));
        setCopyStatus('Selection saved on this browser.');
      } catch {
        setCopyStatus('Could not save this selection.');
      }
    }
  }

  function toggleMemory(enabled: boolean) {
    setRemember(enabled);
    if (!enabled) {
      decode(input, strategy, limit, false);
      return;
    }
    try {
      personal.reset();
      const raw = localStorage.getItem(storageKey);
      const records = selections.parse(raw ? JSON.parse(raw) : []);
      for (const record of records)
        personal.record(record.source, record.target, record.count);
    } catch {
      personal.reset();
      setCopyStatus('Could not read saved selections.');
    }
    decode(input, strategy, limit, true);
  }

  function keydown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (candidates.length === 0 || event.nativeEvent.isComposing) return;
    if (
      event.altKey &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setSelection((selection + candidates.length + step) % candidates.length);
    }
    if (event.ctrlKey && event.key === 'Enter') {
      event.preventDefault();
      select(selection);
    }
  }

  return (
    <section className="grid gap-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
        <h1 className="text-2xl font-semibold">Transliteration playground</h1>
        <Timing ms={isNative ? decoded?.ms : ms} />
      </div>
      <div className="flex flex-wrap gap-4">
        <Choice
          label="Decoder"
          className="w-full sm:w-58"
          items={playgroundStrategies}
          value={strategy}
          onChange={(next) => {
            setStrategy(next);
            decode(input, next);
          }}
        />
        <Choice
          label="Candidates"
          items={[1, 3, 5, 10, 20].map((value) => ({
            value,
            label: String(value),
          }))}
          value={limit}
          onChange={(next) => {
            setLimit(next);
            decode(input, strategy, next);
          }}
        />
      </div>
      <Collapsible className="min-w-0 text-sm">
        <CollapsibleTrigger
          render={<Button variant="outline" className="max-w-full" />}
        >
          <span className="truncate">
            Model · {custom?.name ?? 'Senkanthal rules'}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 flex flex-wrap items-end gap-3">
          <label className="grid gap-1">
            Import independent model JSON
            <Input
              className="max-w-full"
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void loadModel(file);
              }}
            />
          </label>
          <Button
            variant="outline"
            onClick={() => {
              void loadModel(
                new File([JSON.stringify(exampleModel)], 'example-model.json', {
                  type: 'application/json',
                })
              );
            }}
          >
            Load example model
          </Button>
          {custom && (
            <Button
              variant="outline"
              onClick={() => {
                importId.current++;
                setCustom(undefined);
                decode(input, strategy, limit, remember, builtIn);
              }}
            >
              Use built-in model
            </Button>
          )}
        </CollapsibleContent>
      </Collapsible>
      {isNative && (
        <div className="grid gap-2 text-sm">
          <label className="grid w-fit max-w-full gap-1 font-semibold">
            Select Native ML pack files
            <Input
              type="file"
              multiple
              accept=".bin,.raw"
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                if (files.length) {
                  setSelection(0);
                  native.load(files);
                }
                event.currentTarget.value = '';
              }}
            />
          </label>
          <p className="muted-text text-xs">
            Choose dictionary.raw, lookups_dictionary.bin, segment_mappings.bin,
            source_alphabet.bin, target_alphabet.bin, and soundex_rules.bin
            together.
          </p>
          <p role="status">{nativeStatus}</p>
        </div>
      )}
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <label
          className="grid gap-1 text-sm font-semibold"
          htmlFor="roman-input"
        >
          Roman input
          <Textarea
            id="roman-input"
            className="h-36 resize-y"
            maxLength={512}
            value={input}
            onKeyDown={keydown}
            onChange={(event) => {
              setInput(event.target.value);
              setCopyStatus('');
              decode(event.target.value);
            }}
          />
        </label>
        <div className="grid gap-1">
          <p className="text-sm font-semibold">Tamil output</p>
          <output
            htmlFor="roman-input"
            aria-label="Tamil output"
            lang="ta"
            className="tamil block h-36 min-w-0 overflow-auto rounded-md border border-border bg-muted p-3 text-2xl wrap-anywhere whitespace-pre-wrap"
          >
            {chosen?.text ?? ''}
          </output>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={!chosen}
          onClick={async () => {
            if (!chosen) return;
            try {
              await navigator.clipboard.writeText(chosen.text);
              setCopyStatus('Copied Tamil output.');
            } catch {
              setCopyStatus(
                'Clipboard unavailable. Select the output to copy it.'
              );
            }
          }}
        >
          Copy output
        </Button>
        <p className="muted-text text-xs">
          Alt + ↑ or ↓ to move through candidates. Ctrl + Enter to select.
        </p>
      </div>
      <p role="status" className="-mt-3 min-h-5 text-sm">
        {copyStatus}
      </p>
      <div className="min-w-0 overflow-hidden rounded-md border border-border">
        <h2 className="border-b border-border bg-muted px-3 py-2 text-sm font-semibold">
          Ranked candidates
        </h2>
        {candidates.length === 0 ? (
          <div className="muted-text h-51 px-3 py-4 text-sm">
            {isNative && !decoded
              ? 'Native ML candidates are unavailable.'
              : 'Enter Roman text to see candidates.'}
          </div>
        ) : (
          <ol className="h-51 [scrollbar-gutter:stable] overflow-y-auto">
            {candidates.map(({ text, score }, index) => (
              <li className="border-b border-border last:border-b-0" key={text}>
                <Button
                  type="button"
                  variant="ghost"
                  className="grid w-full grid-cols-[2ch_minmax(0,1fr)_auto] items-center justify-start gap-3 rounded-none px-3 py-2 text-left font-normal whitespace-normal focus-visible:-outline-offset-2 aria-pressed:bg-muted"
                  aria-pressed={selection === index}
                  onClick={() => select(index)}
                >
                  <span className="muted-text font-mono text-xs">
                    {index + 1}
                  </span>
                  <span lang="ta" className="tamil wrap-anywhere">
                    {text}
                  </span>
                  <span className="font-mono text-xs">{score.toFixed(3)}</span>
                </Button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <Collapsible defaultOpen className="grid min-w-0 gap-2">
        <CollapsibleTrigger
          render={<Button variant="outline" className="justify-self-start" />}
        >
          Candidate explanation
        </CollapsibleTrigger>
        <CollapsibleContent className="min-w-0 overflow-hidden rounded-md border border-border">
          {chosen?.segments?.length ? (
            <Table className="table-fixed wrap-anywhere [&_td]:px-2 sm:[&_td]:px-3 [&_th]:px-2 sm:[&_th]:px-3">
              <TableHeader>
                <TableRow>
                  <TableHead>Input</TableHead>
                  <TableHead>Output</TableHead>
                  <TableHead>Origin</TableHead>
                  <TableHead aria-label="Score contribution">
                    <span className="sm:hidden">Score</span>
                    <span className="hidden sm:inline">Score contribution</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {chosen.segments.map((segment, index) => (
                  <TableRow key={index}>
                    <TableCell className="font-mono whitespace-pre-wrap">
                      {segment.source}
                    </TableCell>
                    <TableCell lang="ta" className="tamil">
                      {segment.target}
                    </TableCell>
                    <TableCell>{segment.kind}</TableCell>
                    <TableCell className="font-mono">
                      {segment.score.toFixed(3)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="muted-text p-3 text-sm">
              {isNative
                ? 'Native ML shows candidate scores.'
                : 'Select a candidate to see its explanation.'}
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
      <Collapsible className="border-t border-border pt-3">
        <CollapsibleTrigger render={<Button variant="outline" />}>
          Personal dictionary
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm">
            <Checkbox
              id={memoryId}
              nativeButton
              render={<button type="button" />}
              checked={remember}
              onCheckedChange={toggleMemory}
            />
            <label htmlFor={memoryId}>Remember single-word selections</label>
          </div>
          <Button
            variant="outline"
            disabled={!remember}
            onClick={() => {
              try {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(personal.export(), null, 2)], {
                    type: 'application/json',
                  })
                );
                const link = document.createElement('a');
                link.href = url;
                link.download = 'senkanthal-selections.json';
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch {
                setCopyStatus('Could not export selections.');
              }
            }}
          >
            Export
          </Button>
          <Button
            variant="outline"
            disabled={!remember}
            onClick={() => {
              personal.reset();
              try {
                localStorage.removeItem(storageKey);
                setCopyStatus('Saved selections cleared.');
              } catch {
                setCopyStatus('Could not clear browser storage.');
              }
              decode(input);
            }}
          >
            Reset
          </Button>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

function Comparison() {
  function compare(input: string, timed: boolean) {
    return strategies.map(({ value, label }) => {
      const start = timed ? performance.now() : undefined;
      const results = independent.transliterate(input, {
        strategy: value,
        reproducible: true,
      });
      return {
        label,
        ms: start === undefined ? undefined : performance.now() - start,
        results,
      };
    });
  }
  const [input, setInput] = useState('vanakkam');
  const [rows, setRows] = useState(() => compare('vanakkam', false));
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">Decoder comparison</h1>
      <label className="grid max-w-lg gap-1 text-sm font-semibold">
        Roman input
        <Input
          maxLength={512}
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setRows(compare(event.target.value, true));
          }}
        />
      </label>
      <div className="grid items-start gap-3 md:grid-cols-3">
        {rows.map(({ label, ms, results }) => (
          <article
            key={label}
            className="grid gap-2 rounded-md border border-border p-3"
          >
            <h2 className="font-semibold">{label}</h2>
            <Timing ms={ms} />
            <ol className="list-decimal pl-5">
              {results.map(({ text }) => (
                <li className="tamil break-all" key={text} lang="ta">
                  {text}
                </li>
              ))}
            </ol>
          </article>
        ))}
      </div>
    </section>
  );
}

function Evaluation() {
  const [data, setData] = useState<ReturnType<typeof evaluate>>();
  const format = (value: number) => (value * 100).toFixed(1) + '%';
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">Evaluation</h1>
      <p className="muted-text text-sm">
        Measure the weighted decoder against the authored holdout corpus in this
        browser.
      </p>
      <Button className="w-fit" onClick={() => setData(evaluate())}>
        Run evaluation
      </Button>
      {data && (
        <>
          <dl className="grid grid-cols-2 gap-3 rounded-md border border-border p-3 md:grid-cols-4">
            {[
              ['Cases', String(data.cases)],
              ['Top 1', format(data.top1)],
              ['Top 3', format(data.top3)],
              ['Top 5', format(data.top5)],
              ['Mean reciprocal rank', data.mrr.toFixed(3)],
              ['Character error', format(data.cer)],
              ['Word error', format(data.wer)],
              ['Dictionary coverage', format(data.coverage)],
              [
                'Unseen top 1',
                data.unseenTop1 === null ? '—' : format(data.unseenTop1),
              ],
              ['Warm p50', data.latencyMs.p50.toFixed(2) + ' ms'],
              ['Warm p95', data.latencyMs.p95.toFixed(2) + ' ms'],
              ['Warm p99', data.latencyMs.p99.toFixed(2) + ' ms'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="muted-text text-xs">{label}</dt>
                <dd className="font-mono">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="overflow-x-auto rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Input</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Top candidate</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Rank</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => (
                  <TableRow key={row.roman}>
                    <TableCell>{row.roman}</TableCell>
                    <TableCell>{row.group}</TableCell>
                    <TableCell lang="ta" className="tamil">
                      {row.top}
                    </TableCell>
                    <TableCell lang="ta" className="tamil">
                      {row.expected.join(' / ')}
                    </TableCell>
                    <TableCell>{row.rank || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}

function Findings() {
  return (
    <section className="grid max-w-2xl gap-4 text-sm">
      <h1 className="text-2xl font-semibold">Research findings</h1>
      <article>
        <h2 className="text-lg font-semibold">SB-01 · Native image</h2>
        <p>
          The plugin is an x86 PE32 image with an Authenticode certificate
          table. The local CLI reports the image hash, sections and descriptor
          offsets.
        </p>
      </article>
      <article>
        <h2 className="text-lg font-semibold">SB-02 · Protobuf models</h2>
        <p>
          Seven embedded descriptors validate six files. The segment table
          contains 70,364 records. The lookup dictionary contains 3,480 rules.
          Static traces cover decoder selection, candidate ranking, and user
          history. Native output parity remains unmeasured.
        </p>
      </article>
      <article>
        <h2 className="text-lg font-semibold">SB-03 · Indexed dictionary</h2>
        <p>
          A 64-token Tamil table precedes 217,478 compressed blocks. Exact
          lookup, prefix lookup, and enumeration operate over 3,479,639 keys.
          One native completion branch uses the stored integer for ranking. Its
          training meaning remains open.
        </p>
      </article>
      <article>
        <h2 className="text-lg font-semibold">Compatibility and provenance</h2>
        <p>
          The independent engine uses Senkanthal-authored rules and a small
          authored lexicon. The workbench accepts local model files for
          inspection. Original Windows assets and private report exports remain
          on the research machine.
        </p>
      </article>
    </section>
  );
}

export function Workbench() {
  return (
    <Tabs defaultValue="Playground" className="workbench">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <p className="muted-text text-xs font-semibold tracking-wide uppercase">
              Senkanthal
            </p>
            <p className="text-lg font-semibold">Tamil Transliteration</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="muted-text hidden text-xs sm:inline">
              Local processing
            </span>
            <ThemeChoice />
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <TabsList aria-label="Workbench" className="flex-wrap">
            {sections.map((name) => (
              <TabsTrigger key={name} value={name}>
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <TabsContent value="Playground" keepMounted>
          <Playground />
        </TabsContent>
        {(['Models', 'Binary', 'Dictionary'] as const).map((section) => (
          <TabsContent key={section} value={section}>
            <ResearchPanel section={section} />
          </TabsContent>
        ))}
        <TabsContent value="Compare">
          <Comparison />
        </TabsContent>
        <TabsContent value="Evaluation">
          <Evaluation />
        </TabsContent>
        <TabsContent value="Research">
          <Findings />
        </TabsContent>
      </main>
    </Tabs>
  );
}
