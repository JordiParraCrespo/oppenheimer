# Templates

Code shapes to copy, using a `things` module in the consumer product. Each one
is lifted from the reference file named in its heading. When in doubt, open
that file: the templates follow it, not the other way round. A block opens
with the path it goes to, where `scripts/practices/samples.test.mjs` puts it to
run the practices over it.

## Contents

1. Entity and errors (`consumer/src/modules/hosts/`)
2. Repository, module, tokens, `ConsumerApp`
3. Query hooks and the key ladder (`consumer/src/react/hosts.keys.ts`, `hosts.queries.ts`, `projects.queries.ts`)
4. Route file (`apps/web/src/routes/_authenticated/settings/hosts/index.tsx`)
5. Screen and the list inside it (`projects/screens/projects/`)
6. A row that owns its menu's dialog, and the confirm dialog (`hosts/screens/hosts-settings/host-row.tsx`, the kit's `ConfirmDialog`)
7. Form (`hosts/screens/hosts-settings/rename-host.tsx`)
8. Leaf subscription (`apps/web/src/projects/dialogs/project/project-editor/project-save-button.tsx`)
9. E2E spec (`e2e/tests/web/settings-hosts.spec.ts`)
10. Render-budget spec (`sessions/__tests__/sessions-sidebar-render.spec.tsx`)

---

## 1. Entity and errors

```ts
// packages/frontend/consumer/src/modules/things/thing.entity.ts
/** A thing as the UI needs it. Derived state is a getter, not a field. */
export class ThingEntity {
  constructor(
    public readonly id: string,
    public readonly name: string,
    /** `null` when the API has not reported it; never a placeholder. */
    public readonly lastSeenAt: Date | null,
    public readonly archivedAt: Date | null,
    public readonly createdAt: Date,
  ) {}

  get status(): 'active' | 'archived' {
    return this.archivedAt ? 'archived' : 'active';
  }
}
```

```ts
// packages/frontend/consumer/src/modules/things/things.errors.ts: client fallbacks only; the server's problem document wins
import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

export const ThingsErrors = {
  FETCH_LIST_FAILED: { code: 'THINGS_CLIENT_001', message: 'Failed to load things' },
  CREATE_FAILED: { code: 'THINGS_CLIENT_002', message: 'Failed to create the thing' },
} as const satisfies Record<string, ErrorDefinition>;
```

## 2. Repository, module, tokens

```ts
// packages/frontend/consumer/src/modules/things/things.repository.ts
import { heyApiSdk, type ThingResponseDto } from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core/kernel';
import { injectable } from 'inversify';
import { ThingEntity } from './thing.entity';
import { ThingsErrors } from './things.errors';

function toEntity(data: ThingResponseDto): ThingEntity {
  return new ThingEntity(
    data.id,
    data.name,
    data.lastSeenAt ? new Date(data.lastSeenAt) : null,
    data.archivedAt ? new Date(data.archivedAt) : null,
    new Date(data.createdAt),
  );
}

@injectable()
export class ThingsRepository {
  findAll(): Promise<ThingEntity[]> {
    // `api.body` fails an absent body: a failed read, not an empty collection
    // (`[]` would render "no things" over a request that never succeeded).
    return callApi(ThingsErrors.FETCH_LIST_FAILED, async (api) =>
      (await api.body(heyApiSdk.findThings())).map(toEntity),
    );
  }
}
```

```ts
// packages/frontend/consumer/src/modules/things/things.module.ts
import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { ThingsRepository } from './things.repository';

export const ThingsModule = new ContainerModule(({ bind }) => {
  bind(TOKENS.ThingsRepository).to(ThingsRepository).inSingletonScope();
});
```

A module imports the kernel as `@oppenheimer/frontend-core/kernel`, for a type
too: the root loads React, and `pnpm arch` fails on it (`kernel-without-react`).

Then:

- `src/di/tokens.ts`: the `ThingsRepository` symbol.
- `src/di/consumer-app.ts`: push `ThingsModule` into `consumerModules`, and
  add `get things(): ThingsRepository`.
- `src/modules/things/index.ts`, plus `export * from './things'` in
  `src/modules/index.ts`.

A `things.service.ts` comes with the first use case that does more than call
the repository, and `get things()` answers it from then on
(`packages/frontend/ARCHITECTURE.md`, step 4).

## 3. Query hooks and the key ladder

```ts
// packages/frontend/consumer/src/react/things.keys.ts
'use client';

/**
 * One function per level, each derived from the one above, so any subtree can
 * be named and one invalidation reaches everything under it:
 *
 * ```
 * ['things']                          all
 * ['things', 'list']                  lists() → list()
 * ['things', 'detail', id]            details() → detail(id)
 * ['things', 'detail', id, 'events']  events(id)
 * ```
 */
export const thingsKeys = {
  all: ['things'] as const,
  lists: () => [...thingsKeys.all, 'list'] as const,
  list: () => [...thingsKeys.lists()] as const,
  details: () => [...thingsKeys.all, 'detail'] as const,
  detail: (id: string | undefined) => [...thingsKeys.details(), id] as const,
  events: (id: string | undefined) => [...thingsKeys.detail(id), 'events'] as const,
};
```

```ts
// packages/frontend/consumer/src/react/things.queries.ts
'use client';

import { useQuery, useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import { skipToken, type UseQueryOptions, useQueryClient } from '@tanstack/react-query';
import type { CreateThingInput, ThingEntity } from '../modules/things/thing.entity';
import { useConsumerApp } from './context';
import { mutation } from './mutation';
import { thingsKeys } from './things.keys';

/** What the list is, for every read of it: the key and the fetch, once. */
function useThingListQuery() {
  const app = useConsumerApp();
  return { queryKey: thingsKeys.list(), queryFn: () => app.things.findAll() };
}

/**
 * Pass `select` to subscribe to less than the whole list (one thing's name,
 * the ids), so a refetch that changes nothing the reader shows does not
 * re-render it.
 */
export function useThings<TData = ThingEntity[]>(
  options?: Omit<UseQueryOptions<ThingEntity[], Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<ThingEntity[], Error, TData>({ ...useThingListQuery(), ...options });
}

/** {@link useThings} for a unit under `QueryState`: it suspends, so `data` is always the list. */
export function useSuspenseThings() {
  return useSuspenseQuery<ThingEntity[], Error>(useThingListQuery());
}

/** For a read in an event handler: the list as cached, without subscribing. */
export function useThingsSnapshot(): () => ThingEntity[] | undefined {
  const queryClient = useQueryClient();
  return () => queryClient.getQueryData<ThingEntity[]>(thingsKeys.list());
}

export function useThing(id: string | undefined) {
  const app = useConsumerApp();
  return useQuery({
    queryKey: thingsKeys.detail(id),
    // skipToken, never `enabled`: the input stays in the key and the queryFn needs no `!`.
    queryFn: id ? () => app.things.findOne(id) : skipToken,
  });
}

/** A write that only makes reads stale names them; they refetch in the background. */
export const useArchiveThing = mutation<ThingEntity, string>({
  run: (app, id) => app.things.archive(id),
  invalidates: (_archived, id) => [thingsKeys.lists(), thingsKeys.detail(id)],
});

export const useCreateThing = mutation<ThingEntity, CreateThingInput>({
  run: (app, input) => app.things.create(input),
  // The hook's cache write runs first and is awaited (returning the refetch
  // holds the mutation pending until the list is read); the caller's
  // onSuccess runs after it.
  update: (queryClient, created) => {
    queryClient.setQueryData(thingsKeys.detail(created.id), created);
    return queryClient.invalidateQueries({ queryKey: thingsKeys.lists() });
  },
});
```

`useQuery` and its siblings come from `@oppenheimer/frontend-core/react`: they
share entities, so a refetch that changed one thing hands every other row the
object it had. `pnpm check:structure` fails TanStack's own there. A write that
needs `onMutate` or `onError` of its own is a `useMutation` with
`withCacheOnSuccess(options, update)`, as `useUpdateHostPreferences` is.

Export the hooks the app imports by name from `src/react/index.ts`; the keys
stay in their file (`pnpm check:unused`). Then rebuild
(`pnpm turbo run build --filter @oppenheimer/frontend-consumer`) before the
app typechecks against them. A paged read keys its page (or cursor) under
the level it narrows, and a stream (`sessions.stream.ts`) is a hook of its
own, not a query.

## 4. Route file

```tsx
// apps/web/src/routes/_authenticated/settings/things.tsx
import { createFileRoute } from '@tanstack/react-router';
import { ThingsSettingsScreen } from '@/things/screens/things-settings/things-settings';

/** Settings → Things: what the page is, in one line. */
export const Route = createFileRoute('/_authenticated/settings/things')({
  component: ThingsSettingsScreen,
});
```

- Then an item in `SettingsSidebar`'s group in
  `routes/_authenticated/settings.tsx`, with its `labelKey` under the nav's
  translations.
- A new file regenerates `routeTree.gen.ts`; a rename changes a URL. Both are
  `/tanstack-routing`, which has the check that proves the URL set.
- A search param is a key of a Zod schema in the module's `lib/`
  (`projects/lib/projects-search.ts`), passed to `validateSearch` as it is. A key
  the schema does not name is dropped.

## 5. Screen and the list inside it

```tsx
// apps/web/src/things/screens/things-settings/things-settings.tsx: the read's three rungs, around the unit that reads
import { CreateThingCard } from './create-thing/create-thing';
import { ThingList } from './thing-list/thing-list';
import { ThingListSkeleton } from './thing-list/thing-list-skeleton';

export function ThingsSettingsScreen() {
  const { t } = useTranslation();
  return (
    <>
      <SettingsTitle title={t('settings.things.title')} />
      <CreateThingCard />
      <QueryState>
        <QueryState.Pending>
          <ThingListSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('settings.things.failed')} />
        <QueryState.Data>
          <ThingList />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
```

```tsx
// apps/web/src/things/screens/things-settings/thing-list/thing-list.tsx: reads under Suspense, so `data` is never undefined
import { ThingRow } from './thing-row';

export function ThingList() {
  const { t } = useTranslation();
  const { data: things, error } = useSuspenseThings();

  return (
    <div className="flex flex-col gap-2.5">
      {/* A refetch that fails keeps what is drawn and says so above it. */}
      <ErrorAlert error={error} fallback={t('settings.things.failed')} />
      {things.length === 0 ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Title>{t('settings.things.empty')}</EmptyState.Title>
            <EmptyState.Description>{t('settings.things.emptyHint')}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      ) : (
        things.map((thing) => <ThingRow key={thing.id} thing={thing} />)
      )}
    </div>
  );
}
```

```tsx
// apps/web/src/things/screens/things-settings/thing-list/thing-list-skeleton.tsx: the list's shape before its first answer
/**
 * The list as it will land: its container and gap, rows in the row's own
 * frame at the row's height, a bar per line of the row at that line's height.
 */
export function ThingListSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-2.5">
      <LoadingStatus />
      {['w-40', 'w-32', 'w-36'].map((width) => (
        <div
          key={width}
          aria-hidden
          className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
        >
          <div className="flex flex-col">
            <span className="flex h-6 items-center">
              <Skeleton shape="sm" className={`h-3.5 ${width}`} />
            </span>
            <span className="flex h-5 items-center">
              <Skeleton shape="sm" className="h-3 w-24" />
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Skeleton shape="pill" className="h-5.5 w-14" />
            <span className="flex size-(--control-h-sm) items-center justify-center">
              <Skeleton shape="sm" className="size-3.5" />
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
```

`thing-list/` is a folder of its own because the list reads: the entry of a unit
may, a private file beside the screen may not. Its `<name>-skeleton` is the one
other file the screen may import from it.

The placeholder is the rule in `.agents/rules/frontend-ui.md`, "A placeholder
has the shape of what replaces it": the data's own container, static text
written, a bar per line at the line's height, no `0` for a value not given.
When the row is a component of its own, prefer the row drawn with its data
left out, or a `<Row>Skeleton` beside it in the design system
(`TodoRowSkeleton`), so
the shape has one owner. `pnpm check:structure` fails a `Pending` that is
only a slab (`<Skeleton className="h-16 w-full" />`).

Check each design-system component's props in its file before copying a
call: `EmptyState` is a compound (`EmptyState.Header`, `.Media`, `.Title`,
`.Description`), and `SettingsTitle` takes `title` and an `action` slot,
no description: a page opens on its title alone.

## 6. A row that owns its menu's dialog, and the confirm dialog

```tsx
// apps/web/src/things/screens/things-settings/thing-list/thing-row.tsx: takes its thing, reads nothing
import { ArchiveThingDialog } from '../../../dialogs/archive-thing';
import { ThingActionsMenu } from './thing-actions-menu';

export function ThingRow({ thing }: { thing: ThingEntity }) {
  const { t } = useTranslation();
  const locale = useLocale();
  // Held here, not in the dialog: it opens from a menu that unmounts on close.
  const [archiving, setArchiving] = useState(false);

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
        <div className="flex flex-col">
          <span className="text-fg">{thing.name}</span>
          <span className="text-fg-muted">{formatMediumDate(thing.createdAt, locale)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant={thing.status === 'active' ? 'active' : 'ended'}>
            {t(`settings.things.status.${thing.status}`)}
          </Badge>
          {thing.status === 'active' ? (
            <ThingActionsMenu name={thing.name} onArchive={() => setArchiving(true)} />
          ) : null}
        </div>
      </div>
      {archiving ? <ArchiveThingDialog thing={thing} onClose={() => setArchiving(false)} /> : null}
    </>
  );
}
```

```tsx
// apps/web/src/things/dialogs/archive-thing.tsx: owns its mutation; the failure stays in it
export function ArchiveThingDialog({
  thing,
  onClose,
}: {
  thing: ThingEntity;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const archive = useArchiveThing({
    onSuccess: () => {
      notifySuccess('thingArchived', { name: thing.name });
      onClose();
    },
  });

  return (
    <ConfirmDialog
      title={t('settings.things.archiveTitle', { name: thing.name })}
      description={t('settings.things.archiveDescription')}
      confirmLabel={t('settings.things.archive')}
      pendingLabel={t('settings.things.archiving')}
      pending={archive.isPending}
      error={archive.error}
      errorFallback={t('settings.things.archiveFailed')}
      onClose={onClose}
      onConfirm={() => archive.mutate(thing.id)}
    />
  );
}
```

A row that calls a hook itself (`HostRow` renames in place) is listed under
`reads` in `apps/web/units.cjs`, or becomes a unit.

`ConfirmDialog` (kit, `layout/dialogs/confirm-dialog.tsx`) resolves `error`
through `useErrorMessage()` itself. A choice beside the sentence is a
`ConfirmDialog.Option` in its `children`, as in `RemoveHostDialog`; a count
goes in the description.

## 7. Form

```tsx
// apps/web/src/things/dialogs/edit-thing/edit-thing-form.tsx: props in, onSubmit out, never fetches
export function EditThingForm({
  thing,
  pending,
  error,
  onSubmit,
}: {
  thing: ThingEntity;
  pending: boolean;
  error?: ResolvedErrorMessage;
  onSubmit: (values: UpdateThingDto) => void;
}) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdateThingDto>({
    resolver: useZodResolver(updateThingSchema),
    // `values`, not defaultValues plus an effect: the form follows the record,
    // and a refetch leaves what the person has typed.
    values: { name: thing.name },
    resetOptions: KEEP_TYPED,
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <FieldGroup>
        <ErrorAlert message={error?.message} correlationId={error?.correlationId} />
        <Field data-invalid={Boolean(errors.name)}>
          <FieldLabel htmlFor="thing-name">{t('settings.things.name')}</FieldLabel>
          <Input {...register('name')} id="thing-name" aria-invalid={Boolean(errors.name)} />
          <FieldDescription>{t('settings.things.nameHint')}</FieldDescription>
          <FieldError errors={[errors.name]} />
        </Field>
        <Button type="submit" pending={pending} pendingLabel={t('settings.things.saving')}>
          {t('settings.things.save')}
        </Button>
      </FieldGroup>
    </form>
  );
}
```

- It sits beside the dialog that owns the save (`edit-thing.tsx`). The module's
  `forms/` is for a form several units use (`bots/forms/connect-slack-form.tsx`).
- `useZodResolver`, `KEEP_TYPED` and `ErrorAlert` come from
  `@oppenheimer/frontend-web`; the schema from
  `@oppenheimer/shared/schemas/<area>`, a subpath rather than the root, so the
  import names what it depends on. A new `src/schemas/<area>.schema.ts` is
  that subpath with no `exports` or Vite config.
- The unit that owns the mutation resolves the failure:
  `error={save.error ? resolveError(save.error, t('settings.things.saveFailed')) : undefined}`,
  with `resolveError = useErrorMessage()`.
- A picker (`ChipSelect`, `FieldSelect`, `SegmentedControl`) is a
  `Controller`: `value` and `onValueChange` to the field's `value` and
  `onChange`.

## 8. Leaf subscription

```tsx
// apps/web/src/things/dialogs/edit-thing/thing-preview.tsx: re-renders on its own field, not the form's
export function ThingPreview({ control }: { control: Control<UpdateThingDto> }) {
  const name = useWatch({ control, name: 'name' });
  return <span className="text-fg">{name}</span>;
}
```

The form renders `<ThingPreview control={control} />` and never calls
`watch()` for it. A clock is the same shape: the leaf that draws an age calls
`useNow(60_000)`, the row above it does not.

## 9. E2E spec

```ts
// e2e/tests/web/things.spec.ts
import { expect, test } from '@playwright/test';
import { provisionedUser, reloadFromServer, signInAs } from '../../support/web';

test('creates a thing, keeps it across a reload and archives it', async ({ page }) => {
  const owner = await provisionedUser('things');
  await signInAs(page, owner.user);
  await page.goto('/settings/things');

  // Unique per run: archived rows stay listed.
  const name = `e2e-thing-${Date.now()}`;
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Create', exact: true }).click();

  await reloadFromServer(page);
  const row = page.getByText(name);
  await expect(row).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('Archived')).toBeVisible();

  await owner.api.dispose();
});
```

- Each spec creates what it asserts on (`provisionedUser`, `pairHost` from
  `support/sessions`). No seeded rows.
- Reload with `reloadFromServer` before you assert on persistence: the query
  cache is persisted, so a plain reload can show what the mutation wrote.
- A row menu that refetches under the click is `clickRowAction`.

## 10. Render-budget spec

For a component whose cost is the point. The name ends in
`-render.spec.tsx`, so it runs in the `render-budget` project with the React
Compiler **off**:

```tsx
// apps/web/src/things/__tests__/thing-list-render.spec.tsx
it('a poll that changed one thing re-renders only that row', () => {
  world.set({ things: [first, renamedSecond] });
  expect(renders.get('first')).toBe(1);
  expect(renders.get('renamed')).toBe(1);
});
```

Count renders where the row reaches the design system (mock the primitive and
count its calls), and drive every clock the component has from one store the
test controls: see `sessions-sidebar-render.spec.tsx` for the harness. Write
it so the value feeds back the way the real caller feeds it, or the test
passes on the very shape it was meant to forbid.
