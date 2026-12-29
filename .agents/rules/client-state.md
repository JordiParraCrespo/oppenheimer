---
paths:
  - "apps/web/**/*"
  - "apps/mobile/**/*"
  - "apps/extension/**/*"
  - "packages/frontend/**/*"
---

# Client State: Failures, Races and Live Data

The bugs that hide in a client: a failure drawn as an empty screen, a draft
lost to a failed send, a late response putting old data back, a list that
never hears about a change. The read side of failures is `frontend-ui.md`'s
`QueryState` row; this file is the rest. Prove each rule with a test that
makes the request fail, arrive late or arrive from elsewhere.

## A failure never looks like an answer

- **A read that fails is never drawn as empty, "not found" or a blank
  calendar.** It shows the failure with Try again. In
  `apps/web` that is `QueryState`; the phone app draws the same three states
  (pending, error with retry, data) through its kit's `RecordState`, and a
  screen with a `status === 'error'` it never draws is the bug.
- **A refresh that fails keeps the data on screen and says so beside it.**
  `QueryState` catches a first failure only; a later one is drawn by the
  component that reads, above what is on screen (`frontend-ui.md`, the
  `QueryState` row).
- **A value this build does not know is said to be unknown**, never drawn as
  none, off or fine: the API can be newer than an open tab or an installed app.
- **A write that fails keeps what the person typed.** A composer clears its
  draft optimistically only if `onError` puts it back, unless the person has
  typed something new since. The error shows beside the composer with
  a way to send again.
- **A send while the connection is down is refused visibly, never dropped.**
  The control knows the connection state and disables or queues, saying
  which.
- **A partial failure is reported, not swallowed.** A reply made of several
  sends keeps the one that failed in what the person sees; a routed
  update that failed halfway refreshes what it touched.
- **A background write the person never sees (mark read, acknowledge) is
  retried on the next chance**, not given up after one failure. A
  retry after a lost response checks whether the first attempt landed before
  failing on a precondition that attempt changed.

## A late answer never wins

- **A mutation cancels the reads it is about to replace.** In `onMutate`,
  `queryClient.cancelQueries` on the keys it writes, so a read already in
  flight cannot land after the mutation and put the old value back.
- **A save applies only if it is still the latest.** Two saves of the same
  thing (a drag, then another drag) can answer out of order; keep a sequence
  or compare with the snapshot the save started from, and drop the stale
  answer. An edit dialog compares the person's edits with the
  snapshot it opened on, not with what has loaded since, and sends only what the
  person changed: a field they did not touch may be newer than the form.
- **A refetch never changes what the person is acting on.** The target of a
  pending approve, merge or delete is held by id from the moment it was
  shown, not re-read from the list position.
- **An optimistic id swapped for the stored one keeps the item's UI state**
  (animation, selection, focus): key it by a client id that survives the swap.

## Data other people change arrives without a reload

- **A list another device or the agent can change subscribes to the
  workspace event feed**: a row in `workspace-events.ts` says which event
  refreshes it. A screen that reads once and never subscribes is stale for as long
  as it is open. In the phone app the feed is mounted once at the workspace gate.
- **A read that the feed covers has no poll**: it refetches on its event, and once
  each time the stream comes back. Two kinds also poll while the stream is down: a
  thing someone waits to see finish, and a dot that says something needs them
  (`usePollWhile`, with a `LIVE_POLL` kind that has `streamCanCover`).
- **A write refreshes every read that shows what it changed**: the list, the
  count, the detail, in other modules too.
- **State kept on a device listens to the `storage` event**, so every open tab
  agrees.
- **An indicator built from the stream says when the stream is down.** An
  attention dot that reads a cache the stream feeds goes stale silently when
  the stream drops; refetch on reconnect, or mark it unknown.
- **Every viewer of a shared object hears its change.** When one viewer
  switches a session's device, the others are told too.

## Nothing of one account reaches the next

A device holds several accounts, and a tab or the phone app acts as one of them
(`modules/active-account` in `packages/frontend/core`). A switch cancels the
queries under way, clears the cache (`clear`, not `invalidateQueries`, which
draws the old account's rows until the answer comes) and unmounts every screen,
with its stream and its sockets, while the session is read again
(`useActiveAccountSync`). What outlives a screen is yours to keep apart:

- **An answer that lands after the switch is dropped.** The query client does it
  for a query and for a mutation's own callbacks. A promise of your own reads
  `tabAccountId()` when it starts, and compares before it sends or writes again.
- **Text that is saved nowhere asks first.** Its editor calls `useUnsavedInput`,
  and a way out of the page goes through `useLeaveGuard`, as a switch, Add
  another account and Sign in again do.
- **What a device keeps is kept by account**, through `accountStorage` or the
  container's `IStorageService`, never `localStorage` itself. `deviceStorage`
  holds what is the device's own: the theme, the language, the account it was
  last on.
- **A timer, a socket and a store at the top of a module** are stopped, or kept
  under the account they began with.

## Selection and visibility agree

- **Rows hidden by a filter or a search leave the selection**, or come back
  unselected.
- **A marquee or a select-all takes only what the person can see**, inside
  the scroll container's visible box.
- **A filter's "show done" list includes what the person just marked done**.

## Layout holds at every width, and every control has focus

- **Check each screen at 390, 500 and 900 pixels wide** as well as the
  desktop width (`pnpm screens --widths 1440,900,500,390`): long text truncates or wraps instead of overlapping the
  next column, and nothing sits behind the mobile bottom rail.
- **A component that removes the outline draws its own `focus-visible`
  ring**, and so does every button built on it. `outline-none` also silences
  `focus-visible:outline-2`: leave it out, or draw the ring with
  `focus-visible:ring-2`.
- **The focus outline is for moving with the keys.** After a click it stays
  hidden until Tab or an arrow (`trackPointerFocus`), so a menu opened with
  the mouse never leaves one on its button. A field's halo (`FieldSelect`, the
  bordered chip) is not hidden: it marks the field, however it was reached.
- **A press inside a draggable row does not start the drag** when it lands
  on a control of its own.
- **A list of options exposes the active one to screen readers**
  (`aria-activedescendant` on the input that owns the list).
