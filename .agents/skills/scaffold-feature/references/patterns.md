# Recurring feature shapes

Each entry has the files the shape takes and the one mistake it most often
invites. Paths are relative to `apps/web/src/<module>/` unless they
say otherwise. Read the entries your screen uses.

## Contents

1. A list with a row menu (cards or rows, a destructive action)
2. A create card beside the list
3. An edit, inline or in a dialog
4. A settings page
5. A detail screen for one record
6. A screen gated on state (no workspace, a step not reached)
7. A form with a live preview or checklist, and a form spread over components
8. A multi-call flow
9. A picker over a list the workspace grows
10. A stepped editor page (Settings' Add a host)
11. A page that links elsewhere instead of duplicating a screen

---

## 1. A list with a row menu

The reference is Settings → Hosts.

```
screens/hosts-settings/
  host-list.tsx              the list's QueryState: its skeleton, a first failure, its rows
  host-list-skeleton.tsx     the list's shape while it waits
  host-list-rows.tsx         useSuspenseHostPresence(); the rows, the EmptyState, a failed poll above them
  host-row.tsx               one host; owns what its menu opens (rename, remove)
  host-actions-menu.tsx      the menu: props and callbacks only
  hooks/use-host-rename.ts   useRenameHost(), and whether the rename is open
  lib/host-card.ts           entity → the card's status and meta parts
dialogs/remove-host.tsx      useRemoveHost({ onSuccess: onClose }); props: { host, onClose }
```

- `host-list-rows.tsx` calls the list hook. The screen above it doesn't. It and
  `host-row.tsx` read, so `units.cjs` lists them under `reads`.
- The kernel's `useQuery` and its `useSuspense…` twins share entities across
  refetches, so a poll that changed one host hands every other row the same
  object and the row's props stay equal.
- A row whose menu opens a dialog or an inline edit holds *whether* it is
  open (`const [removing, setRemoving] = useState(false)`), because the
  menu's content unmounts when it closes. The dialog owns the mutation and
  shows its error in place. One row's pending state never disables every row:
  each row, or each dialog, has its own mutation.
- `host-list.tsx` composes the read's states in the kit's `QueryState`.
  `Pending`: nothing, or the list's shape (its container, rows in the row's
  frame at the row's height), until the first answer; never one grey block.
  `Error`, with a `fallback`: an alert with Try again *instead of* the list.
  `Data`: the rows, or an `EmptyState` (the design's empty card) when there are
  none. A poll that fails over rows already drawn keeps them, with an
  `ErrorAlert` above. Don't render a paragraph for any of them.
- Lifecycle state: `Badge variant="active" | "paused" | "ended" | "draft"`,
  or the component that owns the vocabulary (`HostCard status`, `StatusDot`),
  never `destructive` or `secondary`.
- When the list grows past one page, its search, filters and page move into
  the URL and to the server (`frontend-ui.md`); nothing filters one page in
  the browser.
- An action the endpoint's `@CheckPolicies` or a business rule would refuse
  is hidden or disabled with a reason, not offered to end in an error.

**Common mistake:** removing straight from the menu item, with one list-level
`isPending` that disables every row.

## 2. A create card beside the list

```
screens/things-settings/create-thing/
  create-thing.tsx           useCreateThing(), useThingCatalog() if the form needs options
  create-thing-form.tsx      RHF + useZodResolver; props: { onSubmit, pending, error, …options }
  secret-panel.tsx           a one-time value shown after success (if any)
```

- The card owns the mutation and reads the catalog **only if the card draws
  it**. When only the form needs the options, the card reads them to pass
  down; that is fine, because a form can't fetch. What is wrong is a screen
  fetching for the card.
- The form empties itself after success with a new `key`. No effect.
- Success: `notifySuccess('thingCreated')`, the kit's toast by its key under
  `toasts`, or a panel for a one-time secret (an API token, a pairing command).
  Not both. A secret's module never joins `CONSUMER_PERSISTED_FEATURES`.

**Common mistake:** the screen calls `useThingCatalog()` and threads it
through the card into the form. This is the API-keys case the render rules
were written against.

## 3. An edit, inline or in a dialog

Inline, where the value is drawn (a host's name):

```
screens/hosts-settings/hooks/use-host-rename.ts  useRenameHost({ onSuccess }): a save closes the rename, a refusal keeps it open with why
screens/hosts-settings/rename-host.tsx           RHF over renameHostSchema; props: { defaultName, pending, error, onSubmit, onCancel }
```

In a dialog, for more than one field:

```
dialogs/edit-thing/edit-thing.tsx       useUpdateThing({ onSuccess: onClose }); renders the form
dialogs/edit-thing/edit-thing-form.tsx  useForm({ values: toFormValues(thing), resetOptions: KEEP_TYPED, resolver: useZodResolver(updateThingSchema) })
```

- `values` with `resetOptions: KEEP_TYPED`, not `defaultValues` plus an effect:
  the form follows the record, and a refetch leaves what was typed. A dialog
  that can move on to another record gives the form its id as `key`.
- The hook writes the updated row into the cache
  (`setQueryData(thingsKeys.detail(id), updated)`) or invalidates
  `thingsKeys.lists()` when the list derives facts the row alone cannot
  (`useRenameHost` says why it refetches).
- A long dialog puts its middle in `DialogBody`.

## 4. A settings page

Settings is its own chrome beside the console:
`routes/_authenticated/settings.tsx` renders `SettingsShell`, the kit's
`SettingsSidebar` (Account, Workspace, App) and an `Outlet`. Each page is a
child route (`settings/profile.tsx`, `settings/hosts/index.tsx`) mounting one
screen of the module it renders.

- Add the page as a child route (`/tanstack-routing`) and one item in the
  right `SettingsSidebar` group. A count beside an item is its own unit
  (`HostCount`, in `hosts/host-count/`), passed through `renderCount`, so the
  list it reads re-renders the count and not the nav.
- The screen opens with `SettingsTitle`; facts go in `SettingsGroup` +
  `SettingsRow`, lists of machines in `HostCard`s.
- Each part lives in the screen's folder and calls its own hooks: a unit of
  its own when it has private files (`profile-settings/devices/`), else a file
  under `reads` (`profile-settings/time-tracking.tsx`). When the title needs the
  same data as a part, both read it: TanStack dedupes the request, and each
  reader re-renders on its own.

**Common mistake:** a `?section=` pane inside one settings screen, or a
`settings/` module. Neither matches this console.

## 5. A detail screen for one record

```
screens/thing/
  thing.tsx                          composes; takes the id from the route
  thing-overview/thing-overview.tsx  useThing(id)
  thing-overview/thing-hero.tsx      props only
  thing-activity/thing-activity.tsx  useThingActivity(id), paged
```

- The query hook gates on the id with `skipToken`:
  `queryFn: id ? () => app.things.findOne(id) : skipToken`, with
  `queryKey: thingsKeys.detail(id)`. A resource under a record nests under
  its detail key (`installationsKeys.repositories(id)`).
- A record that is not there is a page that says so with a way back, not a
  failure to retry. `SessionScreen` is the reference: its `QueryState.Error`
  draws the kit's `RouteNotFound` for `isSessionNotFound(error)` and
  `RouteError` with a retry for the rest, and `SessionPane`, in
  `QueryState.Data`, reads the one session.

## 6. A screen gated on state

An account with no workspace goes to `/onboarding` from `WorkspaceGate`
(`organizations/workspace-gate/`), which the `_authenticated` layout draws
around every page. In the other direction, the step that names the workspace
sends on a reader who has claimed an address, and the steps after GitHub refuse
a visit that is not part of the walk.

- Redirect only on a **settled, successful, empty** answer:
  `isSuccess && !isFetching && data.length === 0`. While a refetch is in
  flight, or after a failure, render as usual. Otherwise a network blip
  bounces every reader out.
- The target screen redirects back when the condition no longer holds (the
  reader typed the URL, or finished in another tab).
- Guards and redirects are `/tanstack-routing`'s; read it before adding one.

## 7. A form with a live preview or checklist, and a form spread over components

- The preview or checklist is a file beside the form that takes `control` and
  calls `useWatch({ control, name })` itself. The form never calls
  `watch()` for it (`watch()` also makes the compiler bail out).
- A checklist two modules use is a piece of the kit, since no module imports
  another.
- A form whose fields are spread over several components (New session's chips)
  is a React Hook Form store behind a context whose value never changes
  (`new-session-form/hooks/use-new-session-form.ts`). Each chip binds its own
  field with `useController` or `useWatch` and fetches the list it draws: it is
  a unit inside the form's, or a file under its `reads`. The form that owns the
  store reads no field. `new-session-form-render.spec.tsx` asserts a pick
  renders only the chip that was picked.

**Common mistake:** `const [name, host] = watch(['name', 'host'])` at the top
of the form. That re-renders every field on every keystroke.

## 8. A multi-call flow

Ask a host for its home folder, then start a session in it
(`useStartTaskSession`). Or read the stored voice settings, lay one change over
them and save them all (`useUpdateVoiceSettings`).

- The chain is **one hook in the product package**: a `mutation({ run, … })`
  whose `run` awaits the calls one after the other, and whose `invalidates` or
  `update` names exactly what the chain changed.
- The screen calls `mutate(values)` and draws `error` in the kit's
  `ErrorAlert`.

**Common mistake:** a `useMutation({ mutationFn: async () => { await a(); await b(); } })`
in the screen, ending in a bare `invalidateQueries()`.

## 9. A picker over a list the workspace grows

It is a `ChipSelect`, always searchable, in a `Controller`. When the options
come from an endpoint that can hold more than one page, give it
`onQueryChange` pointed at the query that fetches them (debounced there) and
`loading`; it then filters nothing itself. A fixed short list inside a menu is
`DropdownMenuRadioGroup`; a labelled pick in the routine editor is
`FieldSelect`. `frontend-ui.md` has the table.

## 10. A stepped editor page

Settings → Hosts → Add a host fills something in on a page of its own, so the
Settings frame stays around it: `AddHostScreen` at `/settings/hosts/new` draws
`EditorPageBack`, the `PageHeader` parts and `RoutineSteps`. The console pairs a
host in a dialog over the page the reader is on (`hosts/dialogs/add-host.tsx`).
Two frames, one flow: both call the module's `usePairing` and stand behind its
`PairingGate`, so the rules of pairing are written once. New project, New
automation and the like are dialogs too: a surface asks for one with
`useConsoleDialog().open({ kind: 'project' })`, and the authenticated layout
mounts it.

## 11. A page that links elsewhere instead of duplicating a screen

When one screen owns a resource (Settings → Repositories) and another page
wants it (Analytics, over a project whose repositories are not read), the second
page links to the one screen. It isn't a second implementation. Two copies
drift, and a fix only ever lands in one of them.
