import { z } from 'zod';

import { decode, maxLength } from '@/lib/transliterate';

const schema = z.strictObject({
  text: z.string().max(maxLength),
  limit: z.number().int().min(1).max(10).optional(),
});
const headers = { 'Cache-Control': 'no-store' };
const error = (status: number, code: string) =>
  Response.json({ error: { code } }, { status, headers });

export async function POST(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return error(415, 'unsupported_media_type');
  const bytes = new Uint8Array(8192);
  if (Number(request.headers.get('content-length')) > bytes.length)
    return error(413, 'body_too_large');
  const reader = request.body?.getReader();
  let size = 0;
  let input: unknown;
  try {
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) {
        void reader.cancel().catch(() => undefined);
        return error(413, 'body_too_large');
      }
      bytes.set(value, size);
      size += value.length;
    }
    input = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))
    );
  } catch {
    return error(400, 'invalid_json');
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return error(400, 'invalid_request');
  return Response.json(decode(parsed.data.text, parsed.data.limit), {
    headers,
  });
}
