- Are we using the design system properly? Should we include more components. Do we have components that are custom made and should go into the design system?
- Are we using the QueryState?
- We have plenty of comopnents that have an skeleton. Is this okey?
- Are using the composition pattern properly? Check the QueryState component as a success case

````
    <AiPageState
      skeleton={{
        tiles: LIMIT_FIGURES,
        charts: [t('analytics.ai.limits.weeklyTitle'), t('analytics.ai.limits.fiveHourTitle')],
      }}
      loadFailed={t('analytics.ai.limits.loadFailed')}
    >
      <AiLimits />
    </AiPageState>
    ```
````

- This code seems a bit spaguetti:

```
  // A bucket of a day or more is a day; a shorter one in a longer range needs its hour too.
  const daily = (buckets[1] ?? 0) - (buckets[0] ?? 0) >= DAY_MS;
  const pointLabel = oneDay || daily ? axis : at;
  const drawn = [...rows]
    .sort((a, b) => Math.max(0, ...b.values.map(Number)) - Math.max(0, ...a.values.map(Number)))
    .slice(0, TONES.length);
  const series: ChartSeries[] = drawn.map((row, i) => ({
    key: String(i),
    label: accountOf(row),
    tone: TONES[i] ?? 'chart-1',
  }));
  const points = gapPoints(
    buckets.map(pointLabel),
    Object.fromEntries(drawn.map((row, i) => [String(i), row.values])),
  );
  const peak = Math.max(100, ...drawn.flatMap((row) => row.values.map(Number)));
  const ticks = [0, 1, 2, 3, 4].map((step) => (step * Math.ceil(peak / 100) * 100) / 4);
```

Same for the ai-limits. Should we define more hooks/classes or utils? Are we putting maybe not enough logic into the frontend package?
// A bucket of a day or more is a day; a shorter one in a longer range needs its hour too.
const daily = (buckets[1] ?? 0) - (buckets[0] ?? 0) >= DAY_MS;
const pointLabel = oneDay || daily ? axis : at;
const drawn = [...rows]
.sort((a, b) => Math.max(0, ...b.values.map(Number)) - Math.max(0, ...a.values.map(Number)))
.slice(0, TONES.length);
const series: ChartSeries[] = drawn.map((row, i) => ({
key: String(i),
label: accountOf(row),
tone: TONES[i] ?? 'chart-1',
}));
const points = gapPoints(
buckets.map(pointLabel),
Object.fromEntries(drawn.map((row, i) => [String(i), row.values])),
);
const peak = Math.max(100, ...drawn.flatMap((row) => row.values.map(Number)));
const ticks = [0, 1, 2, 3, 4].map((step) => (step * Math.ceil(peak / 100) * 100) / 4);

- How we can avoid this ternary hell?

```
      pace?.status === 'ranOut' && pace.runsOutAt !== null
                  ? t('analytics.ai.limits.ranOutAt', { date: at(pace.runsOutAt) })
                  : pace?.status === 'runsOut'
                    ? t('analytics.ai.limits.runsOutDetail')
                    : pace?.status === 'doesNotRunOut'
                      ? t('analytics.ai.limits.doesNotRunOut')
                      : pace?.status === 'ranOut'
                        ? undefined
                        : gapOf(pace)
```

- I am happy when I see component like `AiToolsBreakdown` where everything is super clear and clean jeje
- Are we following a good hierarchy of components?
- On the other hand when I see this I put less happy:

```
 const { t } = useTranslation();
  const series: ChartSeries[] = [
    { key: 'dispatched', label: t('analytics.bots.runs.dispatched'), tone: 'chart-1' },
    { key: 'skipped', label: t('analytics.bots.runs.skipped'), tone: 'muted' },
    { key: 'failed', label: t('analytics.bots.runs.failed'), tone: 'danger' },
  ];
  const { bars } = calendarBars(data.days, data.runsByDay, locale, (date) =>
    t('analytics.bots.weekOf', { date }),
  );
  const count = (value: number) => formatPoints(value, locale, 0);
  const runsOf = (row: BotAnalyticsAutomation) => row.dispatched + row.skipped + row.failed;
  const all = data.automations.reduce((sum, row) => sum + runsOf(row), 0);
  const label = (row: BotAnalyticsAutomation) => {
    const target = (
      <span className="truncate text-fg-muted">
        {row.deleted
          ? t('analytics.bots.runs.deleted')
          : t(`analytics.bots.runs.${row.target === 'bot' ? 'botTarget' : 'sessionTarget'}`)}
      </span>
    );
    const name = row.deleted ? (
      <span className="truncate">{row.name}</span>
    ) : row.target === 'bot' && row.botId ? (
      <RouterLink
        to="/bots/$botId/settings/routines"
        params={{ botId: row.botId }}
        className="truncate hover:underline"
      >
        {row.name}
      </RouterLink>
    ) : (
      <RouterLink
        to="/automations/$automationId"
        params={{ automationId: row.automationId }}
        className="truncate hover:underline"
      >
        {row.name}
      </RouterLink>
    );
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        {name}
        {target}
      </span>
    );
  };
  const detail = (row: BotAnalyticsAutomation) =>
    [
      t('analytics.bots.runs.detail', {
        dispatched: count(row.dispatched),
        skipped: count(row.skipped),
        failed: count(row.failed),
      }),
      ...row.skips.map((skip) =>
        t('analytics.bots.runs.skipCount', {
          reason: t(`analytics.bots.runs.skips.${skip.reason}`),
          count: skip.runs,
        }),
      ),
    ].join(' · ');
```

I admit that is difficult that always react looks beautiful but we have to try our best to do it

- Can we review slop comments like this one that are not necessary?

```
/** Before the first bot: what bots are for, and New bot, which opens the new bot's chat. */
export function BotsNoBots() {

```

- Is the current structure of directories scalling properly? Are the agents respecting it enough? What should we improve?
- Bots components is super large, what is your opinion about this? We should have a design system components for chat/agentic chat?
- Should we define a new type of component the same way we have dialog?
- Bots is super large and others are smaller this seems to be a code smell. For me happened the same on the API.
- Are the forms uniform. Is the validation good?
