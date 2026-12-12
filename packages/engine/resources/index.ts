import type { WeightedMapping } from '@senkanthal/engine';

export { holdout } from '@senkanthal/engine/resources/holdout';

export const exampleModel = {
  mappings: [{ source: 'ka', target: 'கா', probability: 1 }],
} satisfies { mappings: WeightedMapping[] };
