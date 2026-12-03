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
from that.

## Start from the task, not the layout

- **Name what the person came to do** on this screen, in one sentence,
  before drawing anything. What serves that sentence goes first and largest;
  what does not earns its place or goes.
- **One primary action per view.** One `Button` in the default variant;
  the rest are secondary, ghost or in the row's menu. Two primaries means the
  screen has not decided.
- **Put the action where the eye already is.** A row's actions sit on the
  row, a form's on its save row, a pane's in its header. Not a toolbar at
  the far edge of a wide screen.
- **Reuse a screen's existing shape.** A new list looks like the sessions
  list, a new settings page like the other settings pages, a new detail pane
  like the session pane. A person who knows one screen should already know
  the next.

## Hierarchy comes from position, size and weight, in that order

- **Order and grouping first.** Related things sit together, unrelated ones
  apart; the spacing scale says how far, so nothing needs a box to show it
  belongs.
- **No card inside a card.** A nested surface is a section with a heading or
  a divider, not a second border and shadow.
- **Weight 500 or 600 for emphasis**, never `font-extrabold` or
  `font-black`. The type scale (`text-h2`, `text-operate`, `text-micro`…)
  is the only set of sizes.
- **Colour means something.** Accent is for the primary action and the
  selection, `--status-*` for state. A colour used to decorate stops meaning
  anything when it is needed.
- **Align to one edge.** Labels, icons and controls in a column start on the
  same line; a toolbar's controls share one height (the 28 / 34 / 42 ramp).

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
- **Narrow**: the phone widths in `client-state.md`.

## Every action answers at once

- **Something changes under the pointer within 100 ms**: the button goes
  pending, the row moves, the toggle flips. A request that takes longer
  shows it is running; it never looks like nothing happened.
- **Reversible beats confirmed.** A step the person can undo happens at
  once and offers the undo. A `ConfirmDialog` is for what cannot be undone,
  and its button names the action ("Delete project"), never "OK" or
  "Confirm".
- **Keep what the person typed.** A failed send, a closed dialog, a
  navigation away: the draft survives, or the screen asks before dropping it.
- **Success is quiet** (the toast rule in `frontend-ui.md`): the result on
  screen is the confirmation.

## Keyboard and assistive technology are a way in, not an add-on

- **Everything the pointer can do, the keyboard can**, in reading order.
  Enter submits a form, Escape closes the surface that has focus, arrow keys
  move within a list or menu.
- **Focus goes where the work is.** Opening a dialog focuses its first
  field; closing it returns focus to what opened it. A new row the person
  created is focused or scrolled into view.
- **An icon-only button has an `aria-label`** that says the action, and a
  tooltip with the same words.
- **State is never colour alone.** A failed run has a word or an icon as
  well as red.
- **Motion respects `prefers-reduced-motion`**: anything that moves runs
  under `motion-safe`.

## Motion explains a change, or it is not there

- Transition the property that changes (`transition-colors`,
  `transition-opacity`, `transition-transform`) for 150 to 200 ms; never
  `transition-all`.
- No `hover:scale` on cards, no fade-up as things scroll in, no numbers that
  count up to their value, no pulsing that is not live state.

## Copy and decoration that read as generated

What a model adds to a screen by reflex, and a reader has learned to skip.
Each item applies to every locale, and to every string in
`packages/translations`, not only English.

**Copy.**

- **No eyebrow labels**: small uppercase text above a heading that restates
  it ("SESSIONS" over "Your sessions"). The heading is enough.
- **No decorative numbering** ("01", "§", "//" before a heading). Numbers
  are for steps a person does in order.
- **No reflex subtitle.** A heading gets a line under it only when the line
  says something the heading does not; boilerplate reassurance ("No setup
  required", "Simple but powerful") goes.
- **No telling people how to use the screen** ("Click the button below to
  get started", "Hover for details", "Click to edit"). A control that needs
  instructions needs redesigning; the affordance does the telling.
- **No design notes in the copy** ("(updates in real time)", "powered by
  AI"). If it updates live, it updates live.
- **One fact per status.** A row's meta line keeps the facts the person
  acts on; "Active · Synced · 3 users · v2" chained for density is cut to
  what changes a decision.
- **One cue per field.** A visible label, and a placeholder or helper only
  when it adds something (a format, a limit); never all three saying the
  same thing.
- **No slogans** ("Fast. Simple. Yours."): say what the thing does, with
  the facts the code supports.
- **A button names its result.** "Create project", "Send invite",
  "Connect GitHub"; never "Submit", "OK", "Click here", "Learn more". A link
  names where it goes.
- **An error says what happened and what to do**, in that order, without
  apology or filler: "This link expired. Request a new one." Not "Oops!
  Something went wrong." "Please" adds nothing to an instruction.
- **Plain words.** Sentence case everywhere, active voice, no "seamless",
  "effortless", "powerful", "leverage", "unlock", "supercharge", no
  "not just X but Y". A colon or a new sentence instead of an em dash.

**Decoration.**

- **A badge shows state the data has** ("Paused", "Draft", a count). No
  "New", "Beta", "AI" or "Live" that nothing sets or clears.
- **A dot or a pulse is bound to live state** (working, waiting on you,
  unread). A decorative dot is the first thing a reader stops trusting.
- **No decorative emoji or icon**, and no icon in a tinted square beside
  every item of a list. An icon earns its place by being faster to read than
  the word (a status, a file type, an agent's mark).
- **No coloured stripe on a card's edge** (`border-l-4 border-accent`) unless
  the colour is the row's state.
- **No arrow on a button or link** ("Learn more →"). An arrow in a path the
  person follows ("Settings → Mail") or between two values ("12 → 4 facts")
  is a fact, and stays.
- **No hue-to-hue gradient, gradient text or glow.** The tokens are the
  palette.

**On a chart.** The title says what the numbers show, not which kind of
chart it is; label the series on the line rather than in a legend when there
are few; no frame, heavy gridlines, 3D or shadow; say each number once.

## Before you hand it over

Look at the screen the way a person will, on the local stack (`/local-stack`):

1. With real data, and with the longest and the emptiest data you can make.
2. Light and dark, at desktop width and at 390 px.
3. With the keyboard only, from the address bar to the primary action.
4. Reading only the words: does each string earn its place under the
   section above?

The copy and decoration list is adapted from unslop-ui by Felipe Basurto
(MIT), itself drawing on Lauren Tan's unslop (MIT).
