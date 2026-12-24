import { Panel, Skeleton } from '@oppenheimer/design-system-web';

/** A rising and falling line's points, as heights: a shape, not data. */
const POINTS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

/** An AI page's chart before it answers: its panel and title over a line's shape. */
export function AiChartPanelSkeleton({ title }: { title: string }) {
  return (
    <Panel title={title}>
      <div aria-hidden className="flex h-50 items-end gap-3 pl-10.5">
        {POINTS.map((height, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a point's place is its identity.
          <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 opacity-60 ${height}`} />
        ))}
      </div>
    </Panel>
  );
}
