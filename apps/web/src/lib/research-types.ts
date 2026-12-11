import type { ModelName, recoverDescriptors } from '@senkanthal/google-model';

export type ResearchMode =
  'hex' | 'wire' | 'model' | 'dictionary' | 'descriptors';
export interface ResearchRequest {
  file: File;
  fileVersion: number;
  nativeImage?: { file: File; version: number };
  model: ModelName;
  mode: ResearchMode;
  exact: boolean;
  page: number;
  query: string;
}
export interface ResearchResponse {
  bytes: number;
  sha256: string;
  records?: number;
  prefixLimited?: boolean;
  columns?: string[];
  rows?: (string | number)[][];
  detail?: object;
  descriptors?: ReturnType<typeof recoverDescriptors>[number]['descriptor'][];
  error?: string;
}
