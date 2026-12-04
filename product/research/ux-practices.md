# UX practices for a dense console, read against ours

What the published evidence says about loading, search and navigation,
and forms, feedback and errors, read on 2026-12-03 and set beside what the
console does today. Sources are Nielsen Norman Group, Baymard Institute,
the GOV.UK Design System, W3C WAI (WCAG 2.2, the ARIA practices), GitHub's
Primer, web.dev and the design systems of Stripe, Firefox and SAP, with
library documentation where a number is a default. Each finding is marked
**measured** (a study, benchmark or field data) or **convention** (expert
guidance, a standard, a vendor default). Baymard's percentages come from
e-commerce sites: they say how often a site breaks an expectation, not how
a developer console performs, but the expectations carry over.

The rule agents follow is `../.agents/rules/interface-design.md`; this note
is its evidence, and §4 lists what the console does not do yet.

## 1. Loading and perceived speed

| Finding | Evidence | The console today |
| --- | --- | --- |
| Under 0.1 s a result feels instant; up to 1 s it keeps the train of thought; past 10 s people switch tasks | Card and Miller's perception work as restated by NN/g, *Response times: the 3 important limits*: convention built on measurement. The popular "400 ms Doherty threshold" is not in Doherty and Thadhani's 1982 IBM paper (which measured productivity rising sharply below 1 s) | No budget written down |
| Under 1 s, acknowledge the press but draw no loading state; the flash makes the product feel slower | Primer, *Loading*; NN/g, *Progress indicators*: convention | `QueryState.Pending` draws its placeholder at once, with no delay, so a 150 ms read flashes a skeleton |
| Wait before showing an indicator, then hold it long enough not to flicker: published pairs are 200–300 ms (Stripe), under 200 ms nothing and at least 400 ms once shown (Firefox Acorn), at least 500 ms (SAP Fiori), 500 / 200 ms (`spin-delay`'s defaults) | Vendor conventions; they disagree on the numbers, not the shape | Neither delay nor minimum |
| 1–10 s: an indeterminate indicator near what loads; over 10 s a determinate one with progress in absolute terms ("3 of 50") and a cancel, or a background task | NN/g; Primer. People shown a looping indicator waited about three times longer than those shown nothing (Nebraska-Lincoln study cited by NN/g): measured | Session start shows its steps; no general rule |
| A skeleton is for a large region's first load; one indicator per cluster, not per item | NN/g, *Skeleton screens*; Primer: convention | Held by `frontend-ui.md` ("A placeholder has the shape of what replaces it") |
| Whether skeletons *feel* faster is unsettled: Viget (2017, n=136) found them perceived slowest (2.82 s against 2.41 s for a spinner and 2.29 s blank, same real wait); Mejtoft et al. (ECCE 2018) found them slightly better, not significantly. Their real value is reserving the space | Measured, conflicting | We use them for shape, which is the part the evidence supports |
| Once content is on screen, a refetch keeps it there (a transition or `useDeferredValue`) with a quiet pending cue; never swap it back for a skeleton | React's documentation; Primer: convention | Held: `QueryState`'s doc comment and `frontend-ui.md` (`useDeferredValue` for URL-driven keys) |
| Reserve space for anything that arrives late; a good CLS is ≤ 0.1, poor above 0.25, and a shift within 500 ms of a press is excused | web.dev, *CLS*: measured field metric | Held for placeholders; images and avatars carry sizes |
| Optimistic updates only for writes that nearly always succeed and are harmless to undo (a toggle, a rename, a reorder), never for a delete, a kill or a revoke; a failed one reverts visibly with a retry, never silently | TanStack Query's guide; practitioner writing, no controlled study: convention | 8 mutations use `onMutate`; `client-state.md` owns how a failed write keeps its input |
| For lists people search and return to, pagination or "Load more" over infinite scroll; Baymard's hybrid is 10–30 items, lazy to 50–100, then a button | Baymard testing: measured (e-commerce); NN/g: convention | No list scrolls infinitely; lists page through the URL |
| Back restores scroll position and the pages already loaded; the back/forward cache does not cover in-app navigation | Baymard: 13% of sites do not return people to the same place (measured); TanStack Router's `scrollRestoration` | **Not enabled**: `createRouter` in `../apps/web/src/app.tsx` sets no `scrollRestoration` |
| Prefetch on intent (hover, focus, touch start): about half of 65 ms hovers end in a click, leaving 300 ms+ of head start | instant.page's own data: measured, by the vendor | Held: `defaultPreload: 'intent'`, code only (no route loaders), `defaultPreloadStaleTime: 0` so TanStack Query owns freshness |

## 2. Search, filters and navigation

| Finding | Evidence | The console today |
| --- | --- | --- |
| Debounce a server search at about 200 ms; past 300 ms typing starts to feel late; show its loading cue only after debounce + 300 ms; a list already in memory filters on every key | Algolia's documentation: convention | `searchDebounceMs: 300` (`../packages/frontend/core/src/config/index.ts`), at the top of the range; `ChipSelect` filters in memory when it has no `onQueryChange` |
| No minimum number of characters for lists of tens to hundreds | Library defaults (1); no study: convention, weak | None, as recommended |
| Announce the result count in a `role="status"` region that is already in the DOM | WCAG 4.1.3 (AA), failure F103: standard | 15 `role="status"` regions; list counts are not announced as a rule |
| Highlight the matched substring when results contain the query; bold the *untyped* part for completions | NN/g and Baymard qualitative testing: measured | Not done in lists or `ChipSelect` |
| An empty result says so in the main body, restates the query with the box still filled, and offers a way out; in a filtered list, the active filters as removable chips plus Clear | NN/g eyetracking (a small "no matches" line was skipped): measured | `EmptyState` tiers exist; whether a filtered-empty list names its filters and offers Clear varies by screen |
| Show the search's scope apart from the query ("in Sessions", a scope chip) | NN/g testing: measured | Scope chips (`ChipSelect`) on New session; lists vary |
| Applied filters visible as removable chips with Clear all; 28% of benchmarked sites have none and their testers got lost | Baymard: measured | Filters live in menus (`DropdownMenuSub` per facet); no applied-filter row |
| Apply filters at once when results return in under 1 s; batch with an Apply button only when slow | NN/g, *Applying filters*: measured and convention | Instant, as recommended |
| A count beside each facet option, options with 0 greyed | Baymard guideline 467, rated essential: measured | Not done |
| Query, filters and sort in the URL; each committed change a history entry, each keystroke a replace; Back closes an overlay before it leaves the page. 59% of sites break a Back expectation | Baymard: measured | Held: `frontend-ui.md` ("A list's query lives in the URL") |
| A command palette holds every action and destination with aliases and its shortcut shown, ranks fuzzy matches across groups, toggles from anywhere, returns focus on Esc | Superhuman's, Linear's and Retool's writing: convention | `command-palette.tsx`, ⌘K / Ctrl+K through `useHotkey` |
| `?` lists the shortcuts, `/` focuses search, `j`/`k` move rows, Esc closes; show each shortcut in its tooltip and menu row (`<kbd>`, `aria-keyshortcuts`) | Primer; NN/g, *UI accelerators*: convention | Only ⌘K; no `?` sheet, no `/` |
| A single-key shortcut can be turned off or remapped, or works only while its component has focus; none fires in a text field or while an IME composes | WCAG 2.1.4 (A), failure F99: standard | `edge-cases.md` owns IME and Escape; no single-key shortcuts exist yet |
| Sticky header row on long tables, sort arrow and `aria-sort` on the sorted column only; dates default to newest first | NN/g, *Data tables*; Chrome's guidance: convention | `PullRequestTable` and lists; not checked one by one |
| Truncate only with at least 4 characters left, the full text in a tooltip focus also opens; paths, branches and ids truncate in the middle | PatternFly, Primer, Wikimedia Codex: convention | End truncation everywhere; branches and paths lose their ends |
| After create, land on the new item or the list with its row marked; after delete, on the parent list | GOV.UK; NN/g: convention | Held in most features (`frontend-ui.md`'s toast rule says when to also toast) |

## 3. Forms, feedback and errors

| Finding | Evidence | The console today |
| --- | --- | --- |
| Validate when the field is left, not while typing: success +22%, errors −22%, time −42% against submit-only; validating while typing was worst | Wroblewski, *Inline validation* (n=22): measured, small | Held: React Hook Form `mode: 'onTouched'` |
| "Reward early, punish late": once a field shows an error, re-check on every input and clear it as soon as it is right; an empty field is checked on submit | Smashing, Baymard (31% of sites have no inline validation): convention, measured base rate | Held by `onTouched` (re-validates on change after the first blur) |
| On a failed submit, focus a summary that links to each field, wording identical to the inline message | GOV.UK, *Error summary*: convention | Focus moves to the first invalid field; no summary. Fine for our short forms |
| An error message says what happened and how to fix it in the label's words; no "please", "sorry", "invalid", "oops", "An error occurred" | GOV.UK, *Error message*: convention | Partly: 11 strings start "Please"; see `interface-design.md` |
| Labels outside the field; a placeholder is never the label | NN/g, *Placeholders*: measured (observation) | Held by `forms.md` (`Field` with a label) |
| Mark required and optional fields both; marking only optional fields led 32% of testers into an error | Baymard: measured | Not consistent |
| Size a field to its answer (a port, a year); state a limit in the hint rather than rely on `maxlength` | Baymard; GOV.UK: convention | Fields fill their column |
| `autocomplete` by purpose (WCAG 1.3.5, AA); `spellcheck="false"` and no auto-capitalise on identifiers (tokens, branches, hosts) | Standard; Baymard: measured | 11 fields set `spellCheck={false}`; not a rule |
| Keep a submit enabled and explain on press; a control that must stay disabled says why in visible text beside it | Adam Silver; NN/g: convention | No form disables submit on `isValid` (held); 30 `Button`s take `disabled` elsewhere, some without a reason on screen |
| Confirm only what is serious and cannot be undone; the dialog names the object and the effect; buttons are outcomes; prefer undo; type-to-confirm only for the rarest | NN/g, *Confirmation dialogs*: convention | `ConfirmDialog`'s doc comment holds the wording; undo is rare (9 strings mention it) |
| A toast confirms something visible elsewhere and never carries an error; Primer does not use toasts at all | NN/g; Primer: convention | Held: `frontend-ui.md`'s toast rule, errors inline |
| A toast with an action pauses on hover and focus and is not the only way to that action (WCAG 2.2.1); 4–10 s on screen | WCAG; Material: standard and convention | Sonner pauses on hover by default; no rule against an undo that lives only in a toast |
| Announce async results without moving focus: `role="status"` polite, `role="alert"` only for urgent errors | WCAG 4.1.3 (AA): standard | `LoadingAnnouncer` for loading; results not as a rule |
| A dialog focuses its first field (the least destructive button for an irreversible action), traps Tab, closes on Esc, returns focus to its opener, or to the next row when the opener was deleted | W3C ARIA practices: convention | Base UI's dialog traps and returns focus; the deleted-opener case is not handled as a rule |
| On a route change, focus the new view's heading and announce its title | Gatsby and Fable testing (5 sessions): measured, small | Not done: neither focus nor an announcement on navigation |
| Pointer targets at least 24 × 24 CSS px, or spaced so a 24 px circle touches no other | WCAG 2.5.8 (AA): standard | The 28 px control ramp clears it; icon buttons in dense rows are the risk |
| Focus visible (2.4.7, AA) and not hidden by sticky headers or toasts (2.4.11, AA); contrast 4.5:1 for text, 3:1 for controls, icons and focus rings | WCAG: standard | `client-state.md` owns `focus-visible`; tokens are meant to meet contrast, unchecked |
| Every empty state says why and offers the next action; first use, no results, cleared and failed are four different screens, and failed is not empty | NN/g, *Empty states*: convention | Held: `EmptyState` tiers, `QueryState.Error`, and `client-state.md` ("A failure never looks like an answer") |

## 4. What the console does not do yet

In order of what a person would notice first:

1. **Skeletons flash on fast reads.** `QueryState.Pending` shows at once.
   Hold it back about 300 ms and, once shown, keep it at least 400 ms
   (inside the kit, so every section gets it); a cached read never shows it.
2. **Back loses the scroll position.** Turn on the router's
   `scrollRestoration`, give inner scroll panes a
   `data-scroll-restoration-id`, and keep loaded pages in the query cache.
3. **A route change says nothing to a screen reader.** Focus the new
   view's heading (or announce its title) after navigation.
4. **Filters are invisible once chosen.** An applied-filter row of
   removable chips with Clear all on the filtered lists, and a count per
   facet option where the API can give it.
5. **Matches are not highlighted** in list search results and in
   `ChipSelect`.
6. **Identifiers truncate at the end.** A middle truncation for branches,
   paths and ids, with the full value on focus as well as hover.
7. **Shortcuts are undiscoverable.** A `?` sheet, `/` to search, and the
   shortcut shown beside each palette and menu entry.
8. **Smaller:** search debounce from 300 to about 200 ms; announce list
   result counts; `spellcheck="false"` on every identifier field; required
   and optional marked; a disabled control always says why beside it.

The parts that only state a practice went into
`../.agents/rules/interface-design.md` with this note. Each item above is
behaviour, and would be its own pull request.
