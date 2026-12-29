---
name: interface-design
description: Design what a console screen shows, says and how it answers before writing its markup, then review the change against the checklist before committing. Use it on every change a person will see in the console or the phone app (apps/web, apps/mobile, packages/frontend, the design systems, packages/translations): a new or changed screen, section, dialog, menu, list, search, empty state, error or button label, even a one-line copy change. It catches what agents leave out: the states besides the happy path, why a control cannot be used, a way out of an empty result, and copy or decoration that reads as generated.
---

# Interface design

The standard is `.agents/rules/interface-design.md`, with its evidence in
`product/research/ux-practices.md`. This skill is the process that applies
it. Most of what goes wrong is not a wrong class but a state nobody drew, so
the work starts with a list and ends with a check.

## 1. Before any markup: write the list

Write these down (in your reply or a scratch note), for the screen or the
part of it you are changing:

1. **The task.** One sentence: what the person came here to do.
2. **The primary action.** One per view. Everything else is secondary, ghost
   or in a menu.
3. **Every state it can be in**, and what each one shows:
   - empty the first time (what this is for, the one action that fills it);
   - empty because someone cleared it (short: a confirmation, no lesson);
   - empty because a search or filter hid everything (the query shown, a way
     to clear it);
   - loading (the shape of what comes), failed (what failed, what to do);
   - one item, the usual count, many; the longest real name;
   - not allowed or not possible right now (no permission, a host offline):
     **why, and what to do about it**, in visible text, not only a tooltip.
4. **The words.** Every string you will add, in English, before you add it.
5. **For a flow the console has no screen like**, the two or three well-known
   apps that do the same job, and the order they share (what comes first, what
   sits beside the button). Follow it; do not invent a layout.

When the request names one state, still list the others it touches, and
decide for each what it shows after your change. An explanation written for
someone new must not reach someone who just finished their work there: tell
the two apart (a flag, a count of past items, whether the list was ever
filled) or keep the shared screen short and put the explanation where only a
newcomer lands.

## 2. Build it

Follow `.agents/rules/frontend-ui.md` for components and classes and
`.agents/rules/interface-design.md` for the rest. The points agents miss most:

- **A control that cannot be used says why and gives the next step as an
  instruction**: "Checks are still running: merge once they pass", "Ask the
  workspace owner for access". A sentence that only explains the cause
  ("needs checks to pass") leaves the person where they were.
- **A search shows why each result matched**: wrap the matched characters of
  each result's visible text in `<mark>` (case-insensitive, every occurrence)
  and **an empty result offers a way out** (a Clear button, wider scope),
  not only a sentence.
- **A destructive action** goes through the existing confirm dialog, which
  names the thing and what is lost; its button names the action.
- **Copy** says what happened and what to do, in plain words: no "Please",
  "Oops", "Click here", "Learn more", "Submit", slogans or em dashes between
  clauses. Every string in `packages/translations`, English and Spanish.
- **No decoration without state**: no eyebrow restating a heading, no emoji,
  no icon in a tinted square per item, no badge or dot nothing drives, no
  gradient (`KeepsakeCard` is the one exception), no arrow on a button.
- **A badge marks the exception.** The normal state (connected, active, done)
  is muted text or nothing; only the row that needs attention gets a badge.
- **A row that opens something is clickable all over**: one link or button
  stretched over it, its other actions beside that link, not a small "View" or
  eye button at the end.
- **A dialog never opens a dialog.** Pick inline (a searchable field, a
  popover, a step in the same card); a delete closes the form into the
  confirm, and Cancel brings the form back as it was.
- **Late content has its room kept**: an image, a preview or a banner that
  arrives after the first paint moves nothing.
- **Reuse the existing component** (`EmptyState`'s parts, `ConfirmDialog`,
  the module's own dialogs) rather than hand-built `div`s.

## 3. Critique it, then take things away

Look at the screen you built (the screenshot when the stack is up, the markup
when it is not) beside the one-sentence task from step 1. Go through
everything on it and ask what the person would miss if it were gone. Remove
what they would not:

- a greeting or a line that introduces the page;
- a summary tile whose figure nobody decides anything by;
- a filter, a tab or a sort the request did not ask for, on a list short
  enough to read;
- a second line on a row that repeats the first, or that no one acts on;
- a helper that reads the label back, or a note under a button that says what
  the button says;
- a badge on a row that is as it should be.

Then look once more. Say in your final message what you removed, or that
nothing was left to remove. This pass covers what you added; something already
on the screen that fails it is worth a mention, not a silent deletion.

## 4. Before committing: check the diff

Read your own diff against this list and fix what fails. Say in your final
message which lines you checked.

- [ ] Each state from step 1 is drawn, and a person who already uses the
      screen does not get the newcomer's explanation.
- [ ] Anything disabled or refused says why and then what to do, as an
      instruction with a verb, visibly.
- [ ] An empty search or filtered result shows the query and a way out.
- [ ] Each search result highlights the characters that matched.
- [ ] Nothing is deleted or ended without a confirmation that names it.
- [ ] Every button and link names its result.
- [ ] No dialog opens over another; Cancel on a delete's confirm returns to
      the form with what was typed.
- [ ] A row that opens something opens from anywhere on it, and no button or
      link sits inside another.
- [ ] Badges mark only the rows that differ or need attention.
- [ ] Images, previews and late banners have their room kept before they load.
- [ ] No helper repeats its label, and nothing under a submit button explains
      the button.
- [ ] The subtraction pass (step 3) is done.
- [ ] No string uses "Please", "Oops", "Sorry", "Click", "Learn more",
      "Submit", an exclamation mark, or an em dash between clauses.
- [ ] No decoration without state; no new `font-bold`, `transition-all`,
      `uppercase` eyebrow, gradient or edge stripe.
- [ ] Every new string is in both locales.
- [ ] Icon-only controls have an `aria-label`; everything is reachable by
      keyboard.

The eval that measures this is `scripts/evals/interface-design/`.
