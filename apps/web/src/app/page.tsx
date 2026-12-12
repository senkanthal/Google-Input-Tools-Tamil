'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { decode, maxLength, renderText } from '@/lib/transliterate';
import { bundledNativeMlVersion, useNativeMl } from '@/lib/use-native-ml';

const nativeEnabled = Boolean(bundledNativeMlVersion);

export default function Page() {
  const [text, setText] = useState('');
  const [result, setResult] = useState(() => ({ input: '', ...decode('') }));
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const native = useNativeMl(text, 5, nativeEnabled);
  useEffect(() => {
    if (nativeEnabled) return;
    const timer = setTimeout(
      () => setResult({ input: text, ...decode(text) }),
      180
    );
    return () => clearTimeout(timer);
  }, [text]);
  const failure =
    native.pack.kind === 'invalid'
      ? native.pack.error
      : native.current?.kind === 'decode-error'
        ? native.current.error
        : '';
  const decoded =
    native.current?.kind === 'decoded' ? native.current : undefined;
  const pending = nativeEnabled ? !decoded : text !== result.input;
  const tokens = pending ? [] : (decoded?.tokens ?? result.tokens);
  const output = pending ? '' : renderText(text, tokens, choices);
  function edit(value: string) {
    setNotice('');
    setText(value);
    setChoices((previous) =>
      Object.fromEntries(
        Array.from(value.matchAll(/[A-Za-z]+/g), (m) => m.index + m[0])
          .filter((key) => previous[key])
          .map((key) => [key, previous[key]!])
      )
    );
  }
  return (
    <main className="workbench mx-auto max-w-5xl px-5 pb-12">
      <header className="flex items-center justify-between border-b border-border py-5">
        <strong className="text-lg text-primary">Senkanthal</strong>
        <Link
          className="text-sm underline underline-offset-4"
          href="/playground"
        >
          Research Playground
        </Link>
      </header>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight sm:mt-16 sm:text-4xl">
        Type in Tamil
      </h1>
      <p className="muted-text mt-3 mb-6">
        Type Tamil words in Roman letters. Choose a spelling below to change a
        word.
      </p>
      <div className="grid rounded-xl border border-border md:grid-cols-2">
        <section className="min-w-0 p-5">
          <div className="flex items-center justify-between">
            <label htmlFor="roman" className="font-semibold">
              Roman Tamil
            </label>
            <Button variant="ghost" disabled={!text} onClick={() => edit('')}>
              Clear
            </Button>
          </div>
          <textarea
            id="roman"
            className="mt-4 block min-h-28 w-full resize-y text-xl md:min-h-52"
            placeholder="vanakkam"
            spellCheck={false}
            autoCapitalize="none"
            maxLength={maxLength}
            value={text}
            onChange={(event) => edit(event.target.value)}
          />
          <p className="muted-text text-right text-sm">
            {text.length} / {maxLength}
          </p>
        </section>
        <section className="min-w-0 rounded-xl bg-muted p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Tamil script</h2>
            <Button
              disabled={!output}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(output);
                  setNotice('Copied');
                } catch {
                  setNotice('Select the text to copy manually.');
                }
              }}
            >
              Copy
            </Button>
          </div>
          <output
            lang="ta"
            className="tamil mt-4 block min-h-24 text-2xl leading-loose wrap-anywhere whitespace-pre-wrap"
          >
            {output}
          </output>
          <p role="status" className="text-sm">
            {failure || (pending && text ? 'Typing…' : notice)}
          </p>
        </section>
      </div>
      <p className="muted-text my-4 text-sm">
        {nativeEnabled
          ? 'Native ML · Lowercase words up to 32 letters'
          : 'Experimental rules'}{' '}
        · Processed on this device
      </p>
      {tokens.map(({ source, start, candidates }) => (
        <fieldset key={start} className="min-w-0 border-t border-border py-4">
          <legend className="float-left mb-2 w-full font-mono text-sm wrap-anywhere">
            {source}
          </legend>
          <div className="clear-both flex flex-wrap gap-2">
            {candidates.map((candidate) => (
              <Button
                key={candidate}
                lang="ta"
                className="tamil min-h-11 max-w-full wrap-anywhere"
                aria-pressed={
                  (choices[start + source] ?? candidates[0]) === candidate
                }
                variant={
                  (choices[start + source] ?? candidates[0]) === candidate
                    ? 'default'
                    : 'outline'
                }
                onClick={() => {
                  setNotice('');
                  setChoices((old) => ({
                    ...old,
                    [start + source]: candidate,
                  }));
                }}
              >
                {candidate}
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
    </main>
  );
}
