'use client';

import {
  type Candidate,
  PersonalDictionary,
  type Strategy,
  TamilEngine,
} from '@senkanthal/engine';
import { evaluate } from '@senkanthal/engine/evaluate';
import { type KeyboardEvent, useRef, useState } from 'react';

import { ResearchPanel } from '@/components/research-panel';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/select';
import { localModel, selections } from '@/lib/local-model';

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
const storageKey = 'senkanthal-tamil-selections-v1';
const independent = new TamilEngine();

function Timing({ ms }: { ms: number }) {
  return (
    <span className="muted-text font-mono text-xs">{ms.toFixed(2)} ms</span>
  );
}

function Playground() {
  const [input, setInput] = useState('vanakkam');
  const [strategy, setStrategy] = useState<Strategy>('weighted');
  const [limit, setLimit] = useState(5);
  const [selection, setSelection] = useState(0);
  const [copyStatus, setCopyStatus] = useState('');
  const [remember, setRemember] = useState(false);
  const [personal] = useState(() => new PersonalDictionary());
  const [builtIn] = useState(() => new TamilEngine({ personal }));
  const [custom, setCustom] = useState<{ engine: TamilEngine; name: string }>();
  const [candidates, setCandidates] = useState<readonly Candidate[]>(() =>
    independent.transliterate('vanakkam', { explain: true })
  );
  const [ms, setMs] = useState<number>();
  const latest = useRef({ input, limit, remember });
  const importId = useRef(0);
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
    const start = performance.now();
    const ranked = decoder.transliterate(nextInput, {
      strategy: nextStrategy,
      limit: nextLimit,
      explain: true,
      reproducible: !nextRemember,
    });
    setMs(performance.now() - start);
    setCandidates(ranked);
    setSelection(0);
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
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Transliteration playground</h1>
        {ms !== undefined && <Timing ms={ms} />}
      </div>
      <div className="flex flex-wrap gap-4">
        <Choice
          label="Decoder"
          items={[...strategies]}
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
      <details className="text-sm">
        <summary className="font-semibold">
          Model · {custom?.name ?? 'Senkanthal rules'}
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="grid gap-1">
            Import independent model JSON
            <input
              className="field max-w-full"
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void loadModel(file);
              }}
            />
          </label>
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
        </div>
      </details>
      <div className="grid gap-4 md:grid-cols-2">
        <label
          className="grid gap-1 text-sm font-semibold"
          htmlFor="roman-input"
        >
          Roman input
          <textarea
            id="roman-input"
            className="field min-h-32 resize-y text-base"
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
            className="tamil min-h-32 rounded-md border border-border bg-muted p-3 text-2xl break-words whitespace-pre-wrap"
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
        {copyStatus && (
          <p role="status" className="text-sm">
            {copyStatus}
          </p>
        )}
      </div>
      {candidates.length > 0 && (
        <div className="overflow-hidden rounded-md border border-border">
          <h2 className="border-b border-border bg-muted px-3 py-2 text-sm font-semibold">
            Ranked candidates
          </h2>
          <ol>
            {candidates.map(({ text, score }, index) => (
              <li className="border-b border-border last:border-b-0" key={text}>
                <button
                  type="button"
                  className="grid w-full grid-cols-[2ch_1fr_auto] items-center gap-3 px-3 py-2 text-left hover:bg-muted aria-pressed:bg-muted"
                  aria-pressed={selection === index}
                  onClick={() => select(index)}
                >
                  <span className="muted-text font-mono text-xs">
                    {index + 1}
                  </span>
                  <span lang="ta" className="tamil break-all">
                    {text}
                  </span>
                  <span className="font-mono text-xs">{score.toFixed(3)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      {chosen?.segments && (
        <details open className="grid gap-2">
          <summary className="mb-2 text-sm font-semibold">
            Candidate explanation
          </summary>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th>Input</th>
                  <th>Output</th>
                  <th>Origin</th>
                  <th>Score contribution</th>
                </tr>
              </thead>
              <tbody>
                {chosen.segments.map((segment, index) => (
                  <tr key={index}>
                    <td className="font-mono whitespace-pre-wrap">
                      {segment.source}
                    </td>
                    <td lang="ta" className="tamil">
                      {segment.target}
                    </td>
                    <td>{segment.kind}</td>
                    <td className="font-mono">{segment.score.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <details className="border-t border-border pt-3">
        <summary className="text-sm font-semibold">Personal dictionary</summary>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => toggleMemory(event.target.checked)}
            />
            Remember single-word selections
          </label>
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
        </div>
      </details>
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
        <input
          className="field"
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
            {ms !== undefined && <Timing ms={ms} />}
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
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th>Input</th>
                  <th>Category</th>
                  <th>Top candidate</th>
                  <th>Reference</th>
                  <th>Rank</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.roman}>
                    <td>{row.roman}</td>
                    <td>{row.group}</td>
                    <td lang="ta" className="tamil">
                      {row.top}
                    </td>
                    <td lang="ta" className="tamil">
                      {row.expected.join(' / ')}
                    </td>
                    <td>{row.rank || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
          Runtime model selection and candidate ranking remain open research
          questions.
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
  const [section, setSection] =
    useState<(typeof sections)[number]>('Playground');
  const [dark, setDark] = useState(false);
  return (
    <div className="workbench" data-theme={dark ? 'dark' : 'light'}>
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <p className="muted-text text-xs font-semibold tracking-wide uppercase">
              Senkanthal
            </p>
            <p className="text-lg font-semibold">Tamil Transliteration</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="muted-text text-xs">Local processing</span>
            <Button variant="outline" onClick={() => setDark(!dark)}>
              {dark ? 'Light theme' : 'Dark theme'}
            </Button>
          </div>
        </div>
        <nav
          aria-label="Workbench"
          className="mx-auto flex max-w-6xl flex-wrap gap-1 px-4 sm:px-6"
        >
          {sections.map((name) => (
            <button
              key={name}
              aria-current={section === name ? 'page' : undefined}
              onClick={() => setSection(name)}
              className="border-b-2 border-transparent px-3 py-2 text-sm font-medium hover:bg-muted aria-[current=page]:border-primary aria-[current=page]:text-primary"
            >
              {name}
            </button>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div hidden={section !== 'Playground'}>
          <Playground />
        </div>
        {(section === 'Models' ||
          section === 'Binary' ||
          section === 'Dictionary') && (
          <ResearchPanel key={section} section={section} />
        )}
        {section === 'Compare' && <Comparison />}
        {section === 'Evaluation' && <Evaluation />}
        {section === 'Research' && <Findings />}
      </main>
    </div>
  );
}
