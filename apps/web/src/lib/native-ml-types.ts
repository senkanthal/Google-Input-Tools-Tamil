export type NativeMlRequest =
  | { kind: 'load'; files: File[] }
  | { kind: 'load-bundled'; version: string }
  | { kind: 'decode'; id: number; text: string; limit: number };

export type NativeMlResponse =
  | { kind: 'ready' }
  | { kind: 'invalid'; error: string }
  | {
      kind: 'decoded';
      id: number;
      rows: { text: string; score: number }[];
      tokens: { source: string; start: number; candidates: string[] }[];
      ms: number;
    }
  | { kind: 'decode-error'; id: number; error: string };
