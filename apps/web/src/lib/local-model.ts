import { z } from 'zod';

const source = z.string().min(1).max(256);
const target = z.string().max(512);

export const localModel = z
  .strictObject({
    mappings: z
      .array(
        z.strictObject({
          source: source.max(32),
          target: target.max(128),
          probability: z.number().gt(0).lte(1),
        })
      )
      .max(20_000)
      .optional(),
    dictionary: z
      .array(
        z.strictObject({
          source,
          target,
          score: z.number().min(-1_000_000).max(1_000_000),
        })
      )
      .max(20_000)
      .optional(),
  })
  .refine(
    ({ mappings, dictionary }) =>
      Boolean(mappings?.length || dictionary?.length),
    'Include a mapping or dictionary entry'
  );

export const selections = z
  .array(
    z.strictObject({
      source,
      target: target.min(1),
      count: z.int().min(1).max(10_000),
    })
  )
  .max(16_384);
