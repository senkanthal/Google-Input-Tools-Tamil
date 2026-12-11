'use client';

import type { ModelName } from '@senkanthal/google-model';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/select';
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
  const [result, setResult] = useState<ResearchResponse>();
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<ResearchMode>('hex');
  const [model, setModel] = useState<ModelName>('lookups_dictionary');
  const needsDescriptor =
    model !== 'lookups_dictionary' && model !== 'segment_mappings';
  const [query, setQuery] = useState('');
  const [exact, setExact] = useState(false);
  const requestedMode =
    section === 'Dictionary'
      ? 'dictionary'
      : section === 'Models'
        ? 'model'
        : mode;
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
    if (
      !source ||
      !instance ||
      (requestedMode === 'model' && needsDescriptor && !nativeImage)
    )
      return;
    const id = ++last.current;
    const listener = (
      event: MessageEvent<{ id: number; result: ResearchResponse }>
    ) => {
      if (event.data.id === id) setResult(event.data.result);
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
    needsDescriptor,
    exact,
  ]);
  const reset = () => {
    setResult(undefined);
    setPage(0);
  };

  return (
    <section className="grid gap-4">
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
      <label className="grid w-fit gap-1 text-sm font-semibold">
        Research file
        <input
          className="field max-w-full"
          type="file"
          onChange={(event) => {
            reset();
            const file = event.target.files?.[0];
            setSource(file ? { file, version: ++version.current } : undefined);
          }}
        />
      </label>
      {section === 'Dictionary' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            Tamil lookup
            <input
              className="field tamil"
              lang="ta"
              value={query}
              maxLength={256}
              onChange={(event) => {
                reset();
                setQuery(event.target.value);
              }}
            />
          </label>
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={exact}
              onChange={(event) => {
                reset();
                setExact(event.target.checked);
              }}
            />
            Whole word
          </label>
        </div>
      )}
      {section === 'Binary' && (
        <Choice<ResearchMode>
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
        <div className="flex flex-wrap gap-3">
          <Choice<ModelName>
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
          {!needsDescriptor && (
            <label className="grid gap-1 text-sm font-semibold">
              Filter records
              <input
                className="field"
                value={query}
                onChange={(event) => {
                  reset();
                  setQuery(event.target.value);
                }}
              />
            </label>
          )}
          {needsDescriptor && (
            <label className="grid gap-1 text-sm font-semibold">
              Descriptor source (t13n_ime_plugin.dll)
              <input
                className="field max-w-full"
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
          )}
        </div>
      )}
      {source && !result && (
        <p role="status">
          {requestedMode === 'model' && needsDescriptor && !nativeImage
            ? 'Choose the DLL to read its embedded schema.'
            : 'Reading ' + source.file.name + '…'}
        </p>
      )}
      {result?.error && (
        <p role="alert" className="border border-border p-3">
          {result.error}
        </p>
      )}
      {result && !result.error && (
        <>
          {result.prefixLimited && (
            <p className="muted-text text-sm">
              Showing the first 64 prefix matches.
            </p>
          )}
          <dl className="grid gap-1 text-sm">
            <div>
              <dt className="inline font-semibold">File size </dt>
              <dd className="inline">{result.bytes.toLocaleString()} bytes</dd>
            </div>
            <div>
              <dt className="inline font-semibold">SHA-256 </dt>
              <dd className="inline font-mono break-all">{result.sha256}</dd>
            </div>
          </dl>
          {result.detail && (
            <details open>
              <summary>Metadata and interpretation</summary>
              <pre className="mt-2 max-h-96 overflow-auto border border-border bg-muted p-3 text-xs">
                {JSON.stringify(result.detail, null, 2)}
              </pre>
            </details>
          )}
          {result.descriptors?.length ? (
            <details>
              <summary>Descriptor fields, enums and defaults</summary>
              <pre className="mt-2 max-h-96 overflow-auto border border-border bg-muted p-3 text-xs">
                {JSON.stringify(result.descriptors, null, 2)}
              </pre>
            </details>
          ) : null}
          {result.columns && (
            <div className="overflow-x-auto border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted">
                  <tr>
                    {result.columns.map((column) => (
                      <th key={column}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows?.map((row, index) => (
                    <tr key={index}>
                      {row.map((cell, column) => (
                        <td
                          className={
                            requestedMode === 'hex'
                              ? 'font-mono whitespace-nowrap'
                              : ''
                          }
                          key={column}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {result.records !== undefined && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={page === 0}
                onClick={() => {
                  setResult(undefined);
                  setPage(page - 1);
                }}
              >
                Previous
              </Button>
              <span role="status" className="text-sm">
                {result.records
                  ? page * 64 +
                    1 +
                    '–' +
                    Math.min(result.records, (page + 1) * 64) +
                    ' of ' +
                    result.records.toLocaleString()
                  : 'No matching records'}
              </span>
              <Button
                variant="outline"
                disabled={(page + 1) * 64 >= result.records}
                onClick={() => {
                  setResult(undefined);
                  setPage(page + 1);
                }}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
