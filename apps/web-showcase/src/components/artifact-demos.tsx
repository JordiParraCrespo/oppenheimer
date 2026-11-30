'use client';

import {
  ArtifactCard,
  ArtifactCardGrid,
  ArtifactCardSkeleton,
} from '@oppenheimer/design-system-web/artifact-card';

export function ArtifactCardsDemo() {
  return (
    <ArtifactCardGrid className="w-full">
      <ArtifactCard kind="html" title="Signups this week" meta="Ledger · 2h" />
      <ArtifactCard kind="markdown" title="Deploys, week 47: what failed and why" meta="Ledger · 1d · Shared" />
      <ArtifactCard kind="markdown" title="Q4 hiring plan" meta="A deleted bot · 3w" />
      <ArtifactCardSkeleton />
    </ArtifactCardGrid>
  );
}
