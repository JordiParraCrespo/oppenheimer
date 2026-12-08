'use client';

import { Sparkline } from '@oppenheimer/design-system-web/sparkline';
import { Clock, Coins, DollarSign, Gauge, MessageSquare, Play, Timer, Wrench } from '@oppenheimer/design-system-web/icons';
import { KpiGrid, KpiTile, KpiTileSkeleton } from '@oppenheimer/design-system-web/kpi-tile';

/** A month of days from a fixed seed, so the prerender and the browser agree. */
const wave = (n: number, scale: number) =>
  Array.from({ length: 30 }, (_, i) => Math.round((Math.sin(i * 0.45 + n) + 1.3 + i / 30) * scale));

const GAPPED = wave(2, 40).map((value, i) => (i % 9 === 4 || i === 5 || i === 13 ? null : value));

export function KpiTileDemo() {
  return (
    <div className="flex w-full flex-col gap-6">
      <KpiGrid>
        <KpiTile family="time" icon={<Clock />} label="Attended" value="42h 10m" unit="total" series={wave(0, 3)} />
        <KpiTile
          family="spend"
          icon={<Coins />}
          label="Tokens"
          value="18.4M"
          unit="total"
          series={wave(1, 600)}
          detail="Sessions 15.1M · Bots 3.3M"
        />
        <KpiTile family="spend" icon={<DollarSign />} label="Cost at API prices" value="No price" detail="No model in the range has a price." />
        <KpiTile family="limit" icon={<Gauge />} label="Weekly limit" value="64%" />
        <KpiTile family="time" icon={<Timer />} label="Time to answer" value="4m" unit="median" series={GAPPED} detail="p75 11m over 38 answers" />
        <KpiTile family="activity" icon={<MessageSquare />} label="Messages" value="0" unit="total" series={Array.from({ length: 30 }, () => 0)} />
        <KpiTile family="activity" icon={<Wrench />} label="Tool calls" value="12" unit="total" series={[12]} detail="One day: a dot" />
        <KpiTile
          family="outcome"
          icon={<Play />}
          label="Sesiones iniciadas con un agente de revisión"
          value="1.284"
          unit="en total"
          series={wave(3, 20)}
          detail="De 1.410 sesiones activas en el periodo"
        />
      </KpiGrid>
      <KpiGrid>
        <KpiTileSkeleton family="time" icon={<Clock />} label="Attended" sparkline />
        <KpiTileSkeleton family="spend" icon={<Coins />} label="Tokens" sparkline />
        <KpiTileSkeleton family="spend" icon={<DollarSign />} label="Cost at API prices" sparkline />
        <KpiTileSkeleton family="limit" icon={<Gauge />} label="Weekly limit" />
      </KpiGrid>
      <div className="grid w-64 gap-2">
        <span className="text-xs text-fg-muted">Sparkline alone, a gap where nothing was measured</span>
        <Sparkline values={GAPPED} tone="chart-3" />
      </div>
    </div>
  );
}
