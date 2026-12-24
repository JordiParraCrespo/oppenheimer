import type { ModelProvider } from '@oppenheimer/shared/schemas/model-provider';
import { useState } from 'react';

/**
 * Which providers' keys are unfolded under their row. Folded until opened:
 * the provider's tag already says how many keys and how many are spent.
 */
export function useExpandedProviders() {
  const [expanded, setExpanded] = useState<ReadonlySet<ModelProvider>>(() => new Set());
  return {
    isExpanded: (provider: ModelProvider) => expanded.has(provider),
    setExpanded: (provider: ModelProvider, open: boolean) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (open) next.add(provider);
        else next.delete(provider);
        return next;
      }),
  };
}
