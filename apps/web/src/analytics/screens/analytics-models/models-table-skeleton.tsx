import { Panel, Skeleton } from '@oppenheimer/design-system-web';

/** The Models page's table before it answers: its panel and title over one block. */
export function ModelsTableSkeleton({ title }: { title: string }) {
  return (
    <Panel title={title}>
      {/* A block stands in here: the rows are one shape until they land. */}
      <Skeleton shape="sm" className="h-48 w-full opacity-60" />
    </Panel>
  );
}
