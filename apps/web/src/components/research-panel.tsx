'use client';

import type { ModelName } from '@senkanthal/google-model';
import { useEffect, useId, useRef, useState } from 'react';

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
import type { ResearchMode, ResearchResponse } from '@/lib/research-types';

export function ResearchPanel({
  section,
}: {
  section: 'Models' | 'Binary' | 'Dictionary';
}) {
  const [source, setSource] = useState<{ file: File; version: number }>();
  const [nativeImage, setNativeImage] = useState<{
    file: File;
    version: number;
  }>();
  const [response, setResponse] = useState<{
    key: string;
    result: ResearchResponse;
  }>();
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<ResearchMode>('hex');
  const [model, setModel] = useState<ModelName>('lookups_dictionary');
  const needsDescriptor =
    model !== 'lookups_dictionary' && model !== 'segment_mappings';
  const [query, setQuery] = useState('');
  const [exact, setExact] = useState(false);
  const exactId = useId();
  const requestedMode =
    section === 'Dictionary'
      ? 'dictionary'
      : section === 'Models'
        ? 'model'
        : mode;
  const waitingForSchema =
    requestedMode === 'model' && needsDescriptor && !nativeImage;
  const supportsPaging =
    requestedMode === 'hex' ||
    requestedMode === 'dictionary' ||
    (requestedMode === 'model' && !needsDescriptor);
  const requestKey = JSON.stringify([
    source?.version,
    nativeImage?.version,
    requestedMode,
    page,
    query,
    model,
    exact,
  ]);
  const result = response?.key === requestKey ? response.result : undefined;
  const pending = Boolean(source && !result && !waitingForSchema);
  const worker = useRef<Worker | null>(null);
  const last = useRef(0);
  const version = useRef(0);
  useEffect(() => {
    const instance = new Worker(
      new URL('@/lib/research.worker.ts', import.meta.url)
    );
    worker.current = instance;
    return () => {
      instance.terminate();
      worker.current = null;
    };
  }, []);
  useEffect(() => {
    const instance = worker.current;
    if (!source || !instance || waitingForSchema) return;
    const id = ++last.current;
    const listener = (
      event: MessageEvent<{ id: number; result: ResearchResponse }>
    ) => {
      if (event.data.id === id) {
        setResponse({ key: requestKey, result: event.data.result });
      }
    };
    const timer = setTimeout(() => {
      instance.addEventListener('message', listener);
      instance.postMessage({
        id,
        request: {
          mode: requestedMode,
          query,
          exact,
          model,
          file: source.file,
          fileVersion: source.version,
          nativeImage,
          page,
        },
      });
    }, 150);
    return () => {
      clearTimeout(timer);
      instance.removeEventListener('message', listener);
    };
  }, [
    source,
    requestedMode,
    page,
    query,
    model,
    nativeImage,
    requestKey,
    waitingForSchema,
    exact,
  ]);
  const reset = () => {
    setResponse(undefined);
    setPage(0);
  };

  return (
    <section className="grid min-w-0 gap-4">
      <header className="grid gap-1">
        <h1 className="text-2xl font-semibold">
          {section === 'Binary'
            ? 'Binary explorer'
            : section === 'Models'
              ? 'Model explorer'
              : 'Dictionary explorer'}
        </h1>
        <p className="muted-text text-sm">
          {section === 'Dictionary'
            ? 'Inspect dictionary.raw and search its Tamil keys. Values are stored integers with unverified ranking meaning.'
            : 'Choose a local file. The workbench processes it in this browser.'}
        </p>
      </header>
      <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid min-w-0 gap-1 text-sm font-semibold">
          Research file
          <Input
            type="file"
            onChange={(event) => {
              reset();
              const file = event.target.files?.[0];
              setSource(
                file ? { file, version: ++version.current } : undefined
              );
            }}
          />
        </label>
        {section === 'Dictionary' && (
          <>
            <label className="grid min-w-0 gap-1 text-sm font-semibold">
              Tamil lookup
              <Input
                className="tamil"
                lang="ta"
                value={query}
                maxLength={256}
                onValueChange={(next) => {
                  reset();
                  setQuery(next);
                }}
              />
            </label>
            <div className="flex min-h-9 items-center gap-2 text-sm lg:mt-6">
              <Checkbox
                id={exactId}
                nativeButton
                render={<button type="button" />}
                checked={exact}
                onCheckedChange={(next) => {
                  reset();
                  setExact(next);
                }}
              />
              <label htmlFor={exactId}>Whole word</label>
            </div>
          </>
        )}
        {section === 'Binary' && (
          <Choice<ResearchMode>
            className="w-full"
            label="View"
            value={mode}
            onChange={(next) => {
              reset();
              setMode(next);
            }}
            items={[
              { value: 'hex', label: 'Hex and metadata' },
              { value: 'wire', label: 'Protobuf fields' },
              { value: 'descriptors', label: 'Embedded descriptors' },
            ]}
          />
        )}
        {section === 'Models' && (
          <>
            <Choice<ModelName>
              className="w-full"
              label="Model type"
              value={model}
              onChange={(next) => {
                reset();
                setModel(next);
              }}
              items={[
                { value: 'lookups_dictionary', label: 'Lookup dictionary' },
                { value: 'segment_mappings', label: 'Segment mappings' },
                { value: 'source_alphabet', label: 'Source alphabet' },
                { value: 'target_alphabet', label: 'Target alphabet' },
                { value: 'soundex_rules', label: 'Soundex rules' },
                { value: 'configure', label: 'Language pack configuration' },
              ]}
            />
            <div className="min-w-0" hidden={!needsDescriptor}>
              <label className="grid min-w-0 gap-1 text-sm font-semibold">
                Descriptor source
                <Input
                  aria-description="t13n_ime_plugin.dll"
                  type="file"
                  onChange={(event) => {
                    reset();
                    const file = event.target.files?.[0];
                    setNativeImage(
                      file ? { file, version: ++version.current } : undefined
                    );
                  }}
                />
              </label>
            </div>
            <div className="min-w-0" hidden={needsDescriptor}>
              <label className="grid min-w-0 gap-1 text-sm font-semibold">
                Filter records
                <Input
                  value={query}
                  onValueChange={(next) => {
                    reset();
                    setQuery(next);
                  }}
                />
              </label>
            </div>
          </>
        )}
      </div>
      <div className="min-w-0 overflow-hidden rounded-md border border-border bg-background">
        <div className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-3 py-2">
          <h2 className="shrink-0 text-sm font-semibold">Results</h2>
          <p
            role="status"
            aria-label="File status"
            className="muted-text min-w-0 truncate text-right text-sm"
          >
            {!source
              ? 'No file selected'
              : waitingForSchema
                ? 'Choose t13n_ime_plugin.dll'
                : pending
                  ? 'Reading ' + source.file.name + '…'
                  : source.file.name}
          </p>
        </div>
        <div
          aria-busy={pending}
          aria-label="Research results"
          role="region"
          tabIndex={0}
          className="h-[clamp(20rem,48vh,34rem)] min-w-0 [scrollbar-gutter:stable] overflow-y-auto overscroll-contain p-3"
        >
          {result?.error && (
            <p role="alert" className="text-sm break-words">
              {result.error}
            </p>
          )}
          {result && !result.error && (
            <div className="grid min-w-0 gap-3">
              {result.prefixLimited && (
                <p className="muted-text text-sm">
                  Showing the first 64 prefix matches.
                </p>
              )}
              <dl className="grid gap-1 text-sm">
                <div>
                  <dt className="inline font-semibold">File size </dt>
                  <dd className="inline">
                    {result.bytes.toLocaleString()} bytes
                  </dd>
                </div>
                <div>
                  <dt className="inline font-semibold">SHA-256 </dt>
                  <dd className="inline font-mono break-all">
                    {result.sha256}
                  </dd>
                </div>
              </dl>
              {result.detail && (
                <ResultsDisclosure
                  title="Metadata and interpretation"
                  defaultOpen
                >
                  {result.detail}
                </ResultsDisclosure>
              )}
              {result.descriptors?.length ? (
                <ResultsDisclosure title="Descriptor fields, enums and defaults">
                  {result.descriptors}
                </ResultsDisclosure>
              ) : null}
              {result.columns && (
                <div className="min-w-0 border border-border">
                  <Table>
                    <TableHeader className="bg-muted">
                      <TableRow>
                        {result.columns.map((column) => (
                          <TableHead key={column}>{column}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.rows?.map((row, index) => (
                        <TableRow key={index}>
                          {row.map((cell, column) => (
                            <TableCell
                              className={
                                requestedMode === 'hex'
                                  ? 'font-mono whitespace-nowrap'
                                  : ''
                              }
                              key={column}
                            >
                              {cell}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="min-h-13 border-t border-border">
          {supportsPaging && (
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2">
              <Button
                variant="outline"
                disabled={
                  pending || result?.records === undefined || page === 0
                }
                onClick={() => {
                  setPage((current) => current - 1);
                }}
              >
                Previous
              </Button>
              <span
                role="status"
                aria-label="Record range"
                className="min-w-0 text-center text-sm tabular-nums"
              >
                {result?.records
                  ? page * 64 +
                    1 +
                    '–' +
                    Math.min(result.records, (page + 1) * 64) +
                    ' of ' +
                    result.records.toLocaleString()
                  : result?.records === 0
                    ? 'No matching records'
                    : ''}
              </span>
              <Button
                variant="outline"
                disabled={
                  pending ||
                  result?.records === undefined ||
                  (page + 1) * 64 >= result.records
                }
                onClick={() => {
                  setPage((current) => current + 1);
                }}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ResultsDisclosure({
  title,
  children,
  defaultOpen,
}: {
  title: string;
  children: object;
  defaultOpen?: boolean;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="min-w-0">
      <CollapsibleTrigger
        render={
          <Button
            variant="outline"
            className="group w-full justify-between text-left"
          />
        }
      >
        {title}
        <span aria-hidden="true" className="group-data-panel-open:rotate-180">
          ▾
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre className="mt-2 max-h-72 overflow-auto rounded-md border border-border bg-muted p-3 text-xs">
          {JSON.stringify(children, null, 2)}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}
