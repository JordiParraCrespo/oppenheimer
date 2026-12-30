---
paths:
  - "apps/web/**/*"
  - "apps/web-showcase/**/*"
  - "apps/mobile/**/*"
  - "apps/extension/**/*"
  - "packages/frontend/**/*"
  - "packages/translations/**/*"
---

# Interface Design: Building a Screen People Use

How to decide what a screen shows, what it says and how it answers, before
the markup. Which component to use is [`frontend-ui.md`](./frontend-ui.md);
failures, late answers and widths are [`client-state.md`](./client-state.md);
long text, IMEs and copy that over-promises are
[`edge-cases.md`](./edge-cases.md). This file does not repeat them.

The console is a tool someone keeps open all day beside a terminal. It is
quiet, dense and fast; it is not a landing page. Every rule below follows
from that. The names below are the web console's; the phone app follows the
same rules with its own kit (`useReducedMotion`, its `RecordState`).

## Start from the task, not the layout

- **Name what the person came to do** on this screen, in one sentence,
  before drawing anything. What serves that sentence goes first and largest;
  what does not earns its place or goes.
- **One primary action per view.** One `primary` `Button` (the variant a
  `Button` gets when none is given); the rest are `secondary`, `ghost` or in
  the row's menu. Two primaries means the
  screen has not decided.
- **Put the action where the eye already is.** A row's actions sit on the
  row, a form's on its save row, a pane's in its header. Not a toolbar at
  the far edge of a wide screen.
- **Reuse a screen's existing shape.** A new list looks like the sessions
  list, a new settings page like the other settings pages, a new detail pane
  like the session pane. A person who knows one screen should already know
  the next.
- **For a flow the console has no shape for, follow the apps people already
  use.** Name two or three that do this job well and keep the order they
  share: fields in the order a person thinks of them, a total or a summary
  right above the button that commits to it. An order made up here is one
  more thing to learn.

## One modal at a time

A dialog never opens another dialog over itself: two scrims, two crosses and
two Escapes leave the person guessing which one they are in, and what they
typed underneath looks lost.

- **A pick or a small addition stays in the dialog**: a searchable field with
  chips, a popover or menu off the field, a `Disclosure`, a second step in the
  same card. A flow that needs more than that is a route.
- **A delete replaces the dialog it was asked from.** The form closes into the
  `ConfirmDialog`, and Cancel brings the form back with everything typed
  still there. `ProjectEditorDialog` is the example.

## Hierarchy comes from position, size and weight, in that order

- **Order and grouping first.** Related things sit together, unrelated ones
  apart; the spacing scale says how far, so nothing needs a box to show it
  belongs.
- **No card inside a card.** A nested surface is a section with a heading or
  a divider, not a second border and shadow.
- **Emphasis comes from weight**, a step up, not a bigger size or a new
  colour. The classes that allow it are `frontend-ui.md`, "Weight, motion
  and decoration".
- **Colour means something.** `--primary` (the one blue) is for the primary
  action and the selection; state takes the status colours (`--status-*`
  through `Badge`, `StatusDot`'s states); `--accent-*` is the brand palette,
  not a highlight to reach for. A colour used to decorate stops meaning
  anything when it is needed.
- **Align to one edge.** Labels, icons and controls in a column start on the
  same line; a toolbar's controls share one height, on the `--control-h-*`
  ramp (the composer and the chips in `scripts/checks/frontend/control-height-debt.mjs` keep
  their own sizes).

## A row that opens something is the target

- **The whole row opens it**, with the hover wash, a focus ring and, where
  nothing else says the row leads somewhere, one quiet trailing chevron. Never
  a small "View", "Open", "Manage" or eye button as the only way in.
- **One link or button, stretched over the row**, carries the name, so the
  keyboard and a screen reader meet it once, and a link still opens in a new
  tab. The row's other actions (a menu, a switch) sit above it as siblings,
  never inside it.
- **A row with nothing to open takes no hover wash and no chevron.**

## Design every state, not the screenshot

A screen is drawn with real data, then again for each of these. The
components that draw them are `frontend-ui.md`'s table:

- **Empty the first time**: what this is for and the one action that
  fills it. **Empty after a filter**: that the filter hid everything, and
  how to clear it. They are different screens.
- **Loading**: the shape of what is coming. **Failed**: what failed and
  what to do, beside the part that failed, with the rest still usable.
- **One, a few, a lot**: one item, the usual count, and ten times the usual
  count. **Long**: the longest name, title and branch a person can type.
- **Refused**: a person without the permission sees why, not a dead button.
- **Narrow**: the widths in `client-state.md`, "Layout holds at every
  width".

## Nothing moves under the pointer

What arrives late lands in room already kept for it, so the button a person is
reaching for is still there when they press.

- **An image, a thumbnail, a preview or a frame has its size before it
  loads**: `width` and `height`, an `aspect-*`, or a fixed box the picture fits
  inside when its size is not known.
- **A banner, a note or a count that comes after the first paint** has a slot
  that keeps its height, or lands below what the person is using, never above
  it. The answer to something they just pressed may push what is under it.
- A read's placeholder is `frontend-ui.md`, "A placeholder has the shape of
  what replaces it".

## Every action answers at once

- **Something changes under the pointer within 100 ms**: the button goes
  pending, the row moves, the toggle flips. Under a second that is all it
  needs: a spinner that flashes makes the product feel slower. Past a
  second, show progress beside what is loading; past ten, show it in
  absolute terms ("3 of 50") with a way to cancel or carry on elsewhere.
- **Optimistic only when undoing it is harmless.** A toggle, a rename, a
  reorder may show its result before the server answers; a delete, a kill
  or a revoke waits for it. A failed optimistic write goes back visibly,
  with a retry, never silently.
- **Reversible beats confirmed.** A step the person can undo happens at
  once and offers the undo, somewhere other than a toast that times out. A
  `ConfirmDialog` is for what cannot be undone: it names the thing and what
  is lost ("Delete `feat-x` and its worktree? Uncommitted changes are
  lost."), and its button names the action ("Delete session"), never "OK"
  or "Confirm".
- **A control that cannot be used says why**, in visible text beside it (no
  permission, the host is offline), not only in a tooltip. A form's submit
  stays enabled and explains what is missing when pressed.
- **Keep what the person typed**: `client-state.md` owns how a draft
  survives a failed write.
- **Success is quiet when its result is on screen**; it toasts through
  `notifySuccess` only when the reader could miss it (`frontend-ui.md`).

## Keyboard and assistive technology are a way in, not an add-on

- **Everything the pointer can do, the keyboard can**, in reading order.
  Enter submits a form, Escape closes the surface that has focus, arrow keys
  move within a list or menu.
- **Focus goes where the work is.** Opening a dialog focuses its first
  field (the least destructive button, for an action that cannot be
  undone); closing it returns focus to what opened it, or to the next row
  when what opened it was deleted. A new row the person created is focused
  or scrolled into view.
- **A shortcut is shown where its action is** (the palette row, the menu
  item, the tooltip, in `<kbd>`). A single-key shortcut never fires while a
  text field has focus.
- **A pointer target is at least 24 by 24 px**, or spaced so a 24 px circle
  on it touches no other target; dense rows of icon buttons are where this
  breaks.
- **An icon-only button has an `aria-label`** that says the action, and a
  tooltip with the same words; a `title` counts as one.
- **State is never colour alone.** A failed run has a word or an icon as
  well as red, on the screen and not only in a `title` or an `aria-label`.
- **Motion respects `prefers-reduced-motion`.**

## Search and filters show what they are doing

- **The scope is visible apart from the query**: a chip or a label says
  where the search runs.
- **Chosen filters stay in sight** as removable chips with a way to clear
  them all, not only as ticks inside a menu.
- **A search that finds nothing** says so in the body, keeps the query in
  the box, and offers the way out: clear the filters, widen the scope.
- **Show why a row matched**: highlight the matched part of its text.
- **Identifiers truncate in the middle** (branches, paths, ids keep both
  ends), and the full value shows on focus as well as hover.

## Motion explains a change, or it is not there

Something moves to show where a thing went or what changed: a row that
reorders, a panel that opens. Nothing moves to look alive: no cards that
grow under the pointer, no fade-up as things scroll in, no numbers that count
up to their value, no pulsing that is not live state. The classes are
`frontend-ui.md`, "Weight, motion and decoration".

## Copy and decoration that read as generated

What a model adds to a screen by reflex, and a reader has learned to skip.
Each item applies to every locale, and to every string in
`packages/translations`, not only English. Strings that break this list
today are debt, not precedent: fix one when you touch it.

**Copy.**

- **No eyebrow that restates its heading** ("SESSIONS" over "Your
  sessions"). The `.eyebrow` style as a section's own heading, or over a
  title it adds to (the host above "Starting your session"), stays.
- **No decorative numbering** ("01", "§", "//" before a heading). Numbers
  are for steps a person does in order.
- **No page intro.** A page opens on its title, then its content: no
  paragraph under the title saying what the page is for ("Pages your bots
  built for you…", "Servers your sessions run on"). The nav item and the
  page itself say it. `SettingsTitle` takes no description for this reason.
- **No reflex subtitle.** A heading gets a line under it only when the line
  says something the heading does not; boilerplate reassurance ("No setup
  required", "Simple but powerful") goes.
- **No telling people how to use the screen** ("Click the button below to
  get started", "Hover for details", "Click to edit"). A control that needs
  instructions needs redesigning; the affordance does the telling.
- **No design notes in the copy** ("(updates in real time)", "powered by
  AI"). If it updates live, it updates live.
- **A meta line keeps the facts a person acts on.** Two or three joined by
  " · " are fine; "Active · Synced · 3 users · v2" chained for density is cut
  to what changes a decision.
- **One cue per field.** A visible label, and a placeholder or helper only
  when it adds something (a format, a limit, a consequence); never all three
  saying the same thing, and never a sentence that reads the label back
  ("Choose the account you would like to export from" under "Account").
- **Nothing under a submit button that says what pressing it does** ("Clicking
  this button will start your export. Your file will download
  automatically."). The button's own words say it; a cost the person would not
  expect goes above it.
- **No slogans** ("Fast. Simple. Yours."): say what the thing does, with
  the facts the code supports.
- **A button names its result.** "Create project", "Send invite",
  "Connect GitHub"; never "Submit", "OK", "Click here", "Learn more". A link
  names where it goes.
- **An error says what happened and what to do**, in that order, without
  apology or filler: "This link expired. Request a new one." Not "Oops!
  Something went wrong." "Please" adds nothing to an instruction. The one
  exception is the fallback for a failure with no code, which cannot say
  what happened: "Something went wrong. Try again."
- **Plain words.** Sentence case everywhere, active voice, no "seamless",
  "effortless", "powerful", "leverage", "unlock", "supercharge", no
  "not just X but Y". In a sentence, a colon or a new sentence instead of an
  em dash. A lone "—" marks an empty value where the reader compares it with
  others: a table cell, a figure tile, a row of a chart's breakdown. Anywhere else
  (a detail line, a card, a menu) leave out an absent value and its label.

**Decoration.**

- **A badge is for the exception**: the row that failed, is blocked, is
  offline or waits on the person, or the one of a list that differs ("Default",
  "This device"). The state a thing is normally in ("Connected", "Active",
  "Delivered", "On time") is muted text on the meta line, or nothing. When
  every row carries a badge, the one that matters is hidden. The tag of a
  `SettingsListRow` (`kind`) is a badge too.
- **A badge shows state the data has.** No "New", "Beta", "AI" or "Live" that
  nothing sets or clears.
- **No greeting, summary tile or filter nobody asked for.** "Welcome back,
  Sam", three figures over a list and a row of pills are there to fill the
  page. A figure earns its tile when someone decides something by it, a filter
  when the list is too long to read.
- **A dot or a pulse is bound to live state** (working, waiting on you,
  unread). A decorative dot is the first thing a reader stops trusting.
- **No decorative emoji or icon**, and no icon in a tinted square beside
  every item of a list. An icon earns its place by being faster to read than
  the word (a status, a file type, an agent's mark).
- **No coloured stripe on a card's edge** unless the colour is the row's
  state.
- **No arrow on a button or link** ("Learn more →"). An arrow in a path the
  person follows ("Settings → Mail"), between two values ("12 → 4 facts"),
  as a key (`<Kbd>→</Kbd>`) or as a status mark is a fact, and stays.
- **No hue-to-hue gradient, gradient text or glow.** The tokens are the
  palette.

**On a chart.** The title says what the numbers show, not which kind of
chart it is; label the series on the line rather than in a legend when there
are few; no frame, heavy gridlines, 3D or shadow; say each number once.

## Before you hand it over

Look at the screen the way a person will, on the local stack (`/local-stack`):

1. With real data, and with the longest and the emptiest data you can make.
2. Light and dark, at every width `client-state.md` lists.
3. With the keyboard only, from the address bar to the primary action.
4. Reading only the words: does each string earn its place under the
   section above?
5. To take things away: against the one-sentence task, what could go without
   anyone missing it? Remove it, and look again.
