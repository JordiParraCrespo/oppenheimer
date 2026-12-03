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

When the person's request names one state ("make the empty Inbox explain
itself"), still list the others it touches: the screen a returning person
sees must not change for the worse.

## 2. Build it

Follow `.agents/rules/frontend-ui.md` for components and classes and
`.agents/rules/interface-design.md` for the rest. The points agents miss most:

- **A control that cannot be used says why and what to do**: "Checks are
  still running: merge once they pass", not "Merge unavailable".
- **A search shows why each result matched** (highlight the matched text)
  and **an empty result offers a way out** (a Clear button, wider scope),
  not only a sentence.
- **A destructive action** goes through the existing confirm dialog, which
  names the thing and what is lost; its button names the action.
- **Copy** says what happened and what to do, in plain words: no "Please",
  "Oops", "Click here", "Learn more", "Submit", slogans or em dashes between
  clauses. Every string in `packages/translations`, English and Spanish.
- **No decoration without state**: no eyebrow restating a heading, no emoji,
  no icon in a tinted square per item, no badge or dot nothing drives, no
  gradient, no arrow on a button.
- **Reuse the existing component** (`EmptyState`'s parts, `ConfirmDialog`,
  the feature's own dialogs) rather than hand-built `div`s.

## 3. Before committing: check the diff

Read your own diff against this list and fix what fails. Say in your final
message which lines you checked.

- [ ] Each state from step 1 is drawn, and the returning person's screen is
      no worse than before.
- [ ] Anything disabled or refused says why and what to do, visibly.
- [ ] An empty search or filtered result shows the query and a way out.
- [ ] Search results show what matched.
- [ ] Nothing is deleted or ended without a confirmation that names it.
- [ ] Every button and link names its result.
- [ ] No string uses "Please", "Oops", "Sorry", "Click", "Learn more",
      "Submit", an exclamation mark, or an em dash between clauses.
- [ ] No decoration without state; no new `font-bold`, `transition-all`,
      `uppercase` eyebrow, gradient or edge stripe.
- [ ] Every new string is in both locales.
- [ ] Icon-only controls have an `aria-label`; everything is reachable by
      keyboard.

The eval that measures this is `scripts/evals/interface-design/`.
