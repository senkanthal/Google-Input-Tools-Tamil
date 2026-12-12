import { useEffect, useRef, useState } from 'react';

import type { NativeMlRequest, NativeMlResponse } from '@/lib/native-ml-types';

type PackState =
  | { kind: 'missing' | 'loading' | 'ready' }
  | { kind: 'invalid'; error: string };
type DecodeResponse = Extract<
  NativeMlResponse,
  { kind: 'decoded' | 'decode-error' }
>;

type LoadRequest = Extract<NativeMlRequest, { kind: 'load' | 'load-bundled' }>;
export const bundledNativeMlVersion =
  process.env.NEXT_PUBLIC_TAMIL_NATIVE_ML_PACK ?? '';

export function useNativeMl(text: string, limit: number, active: boolean) {
  const worker = useRef<Worker | undefined>(undefined);
  const request = useRef<
    { id: number; text: string; limit: number } | undefined
  >(undefined);
  const sequence = useRef(0);
  const [loadRequest, setLoadRequest] = useState<LoadRequest | undefined>(() =>
    bundledNativeMlVersion
      ? { kind: 'load-bundled', version: bundledNativeMlVersion }
      : undefined
  );
  const [pack, setPack] = useState<PackState>({
    kind: bundledNativeMlVersion ? 'loading' : 'missing',
  });
  const [result, setResult] = useState<{
    text: string;
    limit: number;
    response: DecodeResponse;
  }>();

  function load(files: File[]) {
    worker.current?.terminate();
    worker.current = undefined;
    request.current = undefined;
    setResult(undefined);
    setPack({ kind: 'loading' });
    setLoadRequest({ kind: 'load', files });
  }

  useEffect(() => {
    if (!loadRequest) return;
    let disposed = false;
    try {
      const next = new Worker(
        new URL('./native-ml.worker.ts', import.meta.url)
      );
      worker.current = next;
      next.onmessage = ({ data }: MessageEvent<NativeMlResponse>) => {
        if (worker.current !== next) return;
        if (data.kind === 'ready' || data.kind === 'invalid') {
          setPack(data);
          return;
        }
        const pending = request.current;
        if (pending?.id === data.id) setResult({ ...pending, response: data });
      };
      next.onerror = () => {
        if (worker.current === next)
          setPack({
            kind: 'invalid',
            error: 'The local decoder could not start.',
          });
      };
      next.postMessage(loadRequest);
      return () => {
        if (worker.current === next) worker.current = undefined;
        next.terminate();
      };
    } catch {
      worker.current?.terminate();
      worker.current = undefined;
      queueMicrotask(() => {
        if (!disposed)
          setPack({
            kind: 'invalid',
            error: 'The local decoder could not start.',
          });
      });
      return () => {
        disposed = true;
      };
    }
  }, [loadRequest]);

  useEffect(() => {
    if (!active || pack.kind !== 'ready') return;
    const id = ++sequence.current;
    request.current = { id, text, limit };
    const timer = setTimeout(
      () =>
        worker.current?.postMessage({
          kind: 'decode',
          id,
          text,
          limit,
        } satisfies NativeMlRequest),
      100
    );
    return () => {
      clearTimeout(timer);
      request.current = undefined;
    };
  }, [active, limit, pack.kind, text]);

  const current =
    pack.kind === 'ready' && result?.text === text && result.limit === limit
      ? result.response
      : undefined;
  return { pack, load, current };
}
