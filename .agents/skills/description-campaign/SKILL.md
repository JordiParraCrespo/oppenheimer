---
name: description-campaign
description: "Repo-wide campaign that deletes the descriptive copy a model adds to the console by reflex: the paragraph under a page's title saying what the page is for, and, pass by pass, the other kinds the user picks (empty-state bodies that restate their title, section subtitles, row hints that repeat their label, dialog descriptions that say nothing a confirm needs). Pass by pass, each with a ledger row and a pull request. Use when asked to run, continue or plan the description campaign, to remove page intros, subtitles or descriptions from the console, or when a screen is found opening on a paragraph that explains it."
---

# Description campaign

A console page opens on its title and then its content. The paragraph a
model writes under the title by reflex ("Pages your bots built for you:
reports, tables, write-ups…", "Servers your sessions run on") says what the
nav item and the page already say, and a reader learns to skip it. The user
asked for them gone (`.agents/answers.md`, 2026-12-07), and for the campaign
to go on to the other kinds of descriptive copy one kind at a time, each
kind theirs to pick before a pass starts.

The standard is `.agents/rules/interface-design.md`, "Copy and decoration
that read as generated" ("No page intro", "No reflex subtitle", "No telling
people how to use the screen"). `ledger.md` beside this file is where the
campaign stands: what each pass removed, and the kinds still open.

## The guard

A kind of copy the campaign has removed cannot come back through the
component that drew it: the pass takes the prop away (`SettingsTitle` has
no `description` since pass 1). Where the copy was written by hand in a
screen (the Artifacts page's `<p>` under its `PageHeader`), the rule in
`interface-design.md` is the guard, and `/frontend-audit` reads for it.

## A pass

1. **Pick the kind** from the ledger's "Next". The user picks it: a kind
   not yet in "Passes" is asked before it is built, with a count and two
   or three real examples from the console, and the answer recorded in
   `.agents/answers.md`.
2. **List every instance.** Grep the component's prop and the screens that
   draw the kind by hand (`apps/web/src`, `packages/frontend`, the
   showcase, `apps/mobile`), and read each one: the ledger says how the
   last pass found them.
3. **Remove, by the rules below**: the copy, its keys in every locale of
   `packages/translations` (then `pnpm --filter @oppenheimer/translations
   assemble`), and the prop when nothing else needs it, with the showcase
   and `scaffold-feature`'s templates following.
4. **Record**: the pass's row in `ledger.md`, the count, what was kept and
   why, and what moved to "Next".
5. **Ship**: one `propose` pull request per pass, driven by
   `.agents/skills/steward/SKILL.md`, light and dark screenshots of the
   screens it changed (`/local-stack`).

## The rules a removal follows

- **Remove what restates; keep what informs.** A line goes when it says
  what the title, the label or the nav already says, or how to use the
  screen. A line stays when it carries a fact the person acts on and that
  nothing else on the screen shows: what a delete loses, why a control is
  disabled, a limit, an empty state's one next step.
- **Delete, do not rewrite.** The campaign shortens the console; a line
  that informs and reads badly is a copy fix in its own pull request.
- **No orphans.** A removed string's key leaves every locale in the same
  commit; a prop nothing passes any more leaves the component.
- **The layout closes the gap.** When a line under a title goes, the
  wrapper that stacked them goes too, and the title's row keeps its
  alignment with its actions.
