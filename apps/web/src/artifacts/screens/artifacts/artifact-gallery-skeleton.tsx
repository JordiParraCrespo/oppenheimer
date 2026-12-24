import { ArtifactCardGrid, ArtifactCardSkeleton } from '@oppenheimer/design-system-web';

/** The gallery while it loads: a row of cards in their own shape. */
export function ArtifactGallerySkeleton() {
  return (
    <ArtifactCardGrid>
      <ArtifactCardSkeleton />
      <ArtifactCardSkeleton />
      <ArtifactCardSkeleton />
    </ArtifactCardGrid>
  );
}
