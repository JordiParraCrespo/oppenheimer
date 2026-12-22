# Oppenheimer web console quality review

[Review handoff and implementation order](quality-review-handoff.md) · Source links point to the reviewed revision. Recheck each finding on the target branch.

21–22 December 2026 · revision `04cacce0732ab90f091681d6e2d97af0de90b712` · local research and proposed implementation criteria

**Keep the current division between routes, product queries, the browser kit and the design system.** The most valuable first change is preserving a person's work when a request finishes. A profile refresh can erase typing. The repository watch picker can reverse the displayed choice when an older write settles. Both behaviors occurred in controlled component tests. Grouping files differently would leave both defects intact.

This review starts with the examples in the supplied `feedback/web.md`. It covers the 21 feature directories of `apps/web/src/features`, their route and provider boundaries, and the frontend packages where ownership affects the console. The detailed behavioral investigation concentrated on Profile, Pull Requests, Sessions, Bots, Artifacts, Calendar, Automations, Analytics, Mail, Tasks and WhatsApp. The other entries are targeted source reviews. Recommendations below are proposals for discussion.

## Review conclusions

**Fix lost intent first. Use Analytics to establish the component style, then pilot the directory rules in one module.** The current repository already has a working design system, a product data layer and enforced app boundaries. The recurring costs are decisions expressed twice, reads whose failures are indistinguishable from missing data, and callbacks that act on state newer than their request.

### Final assessment

**Start with the cases where a user loses work or triggers a different action than intended.** The console already has strong shared primitives. Most repeated bugs occur when the data changes underneath an open view. The first implementation milestone should cover Profile edits, Gmail Rename, repository watching, WhatsApp bulk selection and the two Tasks keyboard paths. Give each defect its own regression test and change.

| Decision | Recommendation | Verification |
| --- | --- | --- |
| Directory structure | Pilot direct business modules under src. Group tables and dialogs by workflow, with private rows, fields, hooks and helpers beside their owner. Keep the existing features convention in force until the checker and scaffold support the change. | Automations tables, Project Editor and Bots composer must all fit. Reject imports of private children from outside the unit. |
| React readability | Let sections own reads, forms own drafts and leaves render values. Keep deterministic calculations in local functions. Extract hooks around one interaction or external subscription. | Reject new nested conditional chains in JSX props. Cover status and fallback pairs with a single set of cases. Use prop counts to guide review only. |
| Shared packages | Keep product operations and wire conversion in consumer, browser behavior in frontend/web, and visual primitives in the design system. | A visual primitive can render from plain props. A product rule can run without the browser. Confirm actual callers before promotion. |
| Uniformity | Standardize observable behavior for saving, late responses, refresh failures, pagination, keyboard ownership and selection. | Lint imports and syntax. Exercise transitions with controlled promises, keyboard input and changed records. |
| Separate milestones | Migrate direct effects by category after behavior tests. Document the proven patterns after the pilots. | Preserve cleanup, focus, replay, row render counts and the initial bundle budget. |

**Scope of completion.** The source review covers all 21 business modules and the frontend code they depend on. The recommendations describe a proposed migration. No application files, scaffold, lint rules or permanent tests changed. The evidence below distinguishes source traces, controlled tests and browser checks.

### Priorities and verification

| Order | Work and evidence | Done when |
| --- | --- | --- |
| 1 · Preserve edits and selections | Profile refresh erases typing. A late Gmail rename closes a second draft. An early watch response reverses a newer toggle. A WhatsApp bulk success clears newly selected chats. Each was observed with controlled inputs or callback ordering. | The original sequences preserve the latest intent. A failed operation leaves a recoverable state. Other rows and fields remain independently usable. |
| 2 · Make date and launch behavior consistent | A one-time automation can select today or the day after tomorrow around daylight-saving changes. Bare N reaches the board from a delete confirmation. The Tasks launch shortcut can submit while the button is disabled for an offline host without a chosen folder. | Tomorrow means the next local date in the schedule zone. Button, keyboard shortcut and form submission use the same readiness decision. |
| 3 · Restore usable read states | Tasks session linking and Sessions cloud continuation obscure a failed host or session read. Bots Activity reports empty too early. Artifacts and both bot gateway lists can hide a failed refresh after an empty result. | Test pending, first failure, cached empty, refresh failure and Retry at the smallest region that can recover. Preserve the surrounding draft. |
| 4 · Align visible identity and layout | Stale Automations and Runs pages show impossible ranges. Simultaneous Calendar triggers collide. Analytics Models omits its cache-hit panel from the pending layout. | Use the scheduler’s trigger-and-slot identity. Compare the loaded and pending panel sequence and column spans at narrow and wide widths. |
| 5 · Make components easier to change | AiLimits decides its headline and detail in separate conditional chains. BotComposer separately chooses the error and fallback in different orders. PlaceSelect repeats pane decisions. | For each identified decision, change one branch to change its related outputs. Test missing values, error precedence and all supported variants. |
| 6 · Adopt the architecture incrementally | Group the three Automations tables and their private pieces. Use Project Editor, Calendar, Inbox and the two chat surfaces as counterexamples to a universal table-shaped tree. | The existing import checker accepts supported entries and rejects private imports. Behavior, keyboard use, render budgets and bundle budget hold across the pilot. |

### Additional component checks

| Trigger | Observed result | Recommended contract and regression |
| --- | --- | --- |
| In Tasks, open Link existing after the first session-list read fails with no cache. | The opened picker shows a busy skeleton. Its visible alert is wired to the link write. The session read has already failed and offers no retry in the picker. | Keep list failure and link failure independent. Retry only the failed read, retain the search text and distinguish a successful empty result. [Picker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/sections/link-session-picker.tsx) |
| In Tasks, open Start session for an offline local host without a repository or folder. Focus the prompt and press Ctrl+Enter. | The Start button is disabled. The shortcut calls the submit handler and the production payload builder returns a launch body for that host. The probe stopped at the payload. | Check readiness and pending state in one submit path used by every input method. Verify Ctrl+Enter and Meta+Enter, the blocked home lookup, a valid offline checkout that may queue, and a pending write. [Form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/forms/start-session-form.tsx) · [Payload and readiness](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/lib/start-session.ts) |
| In WhatsApp, select chat A, apply a bulk answer, then select B before A’s request succeeds. | The captured request contains A alone. When the controlled success callback runs, B becomes unchecked too. The defect is loss of selection; the probe observed no write to B. | Reconcile completion against the submitted selection. Preserve later selections and keep failed targets available for retry. Check clearing and reselecting a submitted ID during the request as a separate case. [Chats](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/whatsapp/sections/whatsapp-chats.tsx) · [Bulk action](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/whatsapp/sections/whatsapp-chats-bulk.tsx) |

**Calendar decision.** The scheduler records a cause key using the trigger ID and scheduled instant. Two schedule triggers can therefore represent distinct occurrences at the same instant. Use that identity in the calendar and retain the automation ID as the navigation target. The consumer type permits a null trigger ID. Verify persisted records supply an ID and define handling for older payloads before relying on it in the view. [Scheduler](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/commands/fire-due-schedules/fire-due-schedules.command-handler.ts) · [Consumer representation](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/modules/automations/automation.entity.ts)

### How a component should read

Start the style pilot with **AiLimits**. A contributor changing the wording for an exhausted limit should be able to find both the headline and its explanation in the same case. The proposed call site is small enough to use as a review fixture.

```tsx
const runsOut = runsOutTileText(pace, t, at);

<AnalyticsTile figure={FIGURES.runsOut} value={runsOut.value} detail={runsOut.detail} />
```

| Decision | Standard to adopt | Example to use in review |
| --- | --- | --- |
| Is the calculation part of the render? | Extract a deterministic calculation when it has its own meaningful inputs, result and boundary cases. Keep chart colors, translation and navigation in the presentation owner where appropriate. | Test AiLimitWindow’s account ranking, gaps and ticks with arrays. No hook or mapper class is needed to test them. |
| Is a custom hook earning its name? | Name the external resource or stateful interaction. The reader should find initiation, completion, failure and cleanup wherever applicable. | Bot image previews create and revoke their own object URLs. For BotComposer, keep submission, captured attachments and failure restoration together. Keep keyboard dispatch order visible. [Object URL hook](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/hooks/use-object-url.ts) |
| What belongs in shared UI? | Promote a control when real callers can express their differences through its inputs and events. Keep workflow orchestration under each product owner. | Bots and Sessions already render the design-system ChatComposer. Preserve the shared visual control and the distinct send and terminal lifecycles. [Bots](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/bot-composer.tsx) · [Sessions](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/components/session-chat-composer.tsx) |
| Does a skeleton deserve a component? | Place it at the boundary responsible for pending UI. Verify its regions against the loaded view. An entry exported for a parent loading boundary is legitimate. | Preserve AiToolsBreakdown. Fix the Models layout before promoting more skeletons. |
| Is a form uniform? | Share persisted field constraints, normalization and error conventions. Specify draft ownership, submission readiness and all input methods. | Telegram accepts a typed submit callback. Profile needs a dirty-field policy. The Tasks shortcut shows why checking only a disabled button misses a regression. |
| Is a comment worth keeping? | Preserve explanations of a surprising ordering, invariant or lifecycle. A component name and its JSX should carry ordinary presentation. | Keep Automation Editor’s explanation of distinct Next and Save button keys. The browser’s default click action can submit if React reuses the button. [Footer](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/components/editor-footer.tsx) |

**Enforcement.** Add a syntax-tree fixture for a nested conditional and a passing binary display choice. Baseline existing findings and prevent new ones before migrating individual components. Keep naming quality, effect lifetimes and extraction decisions in code review with the examples above. For app-shell dialogs, the existing request union also supports an exhaustive switch that reports a newly added dialog kind during type checking. Preserve lazy imports so opening one dialog loads its own chunk. [Shell dialog dispatcher](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/providers/console-dialogs.tsx)

### Coverage and limits of the closing pass

The closing pass parsed the production TS and TSX under apps/web/src, including routes, providers and app wiring. The inventory excludes tests, generated files and declaration files. Each column counts files once per pattern. Nested branches are conditional expressions directly inside a true or false branch after stripping parentheses. Effect counts include direct calls to useEffect or useLayoutEffect. Form counts include direct calls to useForm. Boundary counts require a rendered QueryState element. These measurements direct source review and do not establish correctness by themselves.

| Module | Production files | TSX | Nested branches | Effects | Forms | QueryState |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Shell, routes and app wiring | 102 | 98 | 4 | 0 | 0 | 0 |
| analytics | 84 | 59 | 7 | 2 | 0 | 8 |
| artifacts | 19 | 16 | 1 | 0 | 0 | 3 |
| auth | 14 | 12 | 0 | 0 | 4 | 0 |
| automations | 70 | 54 | 7 | 0 | 1 | 7 |
| bots | 329 | 234 | 22 | 12 | 10 | 24 |
| calendar | 35 | 21 | 0 | 1 | 1 | 2 |
| cloud-agents | 5 | 5 | 0 | 0 | 1 | 1 |
| hosts | 22 | 18 | 1 | 0 | 1 | 2 |
| inbox | 61 | 36 | 3 | 5 | 1 | 2 |
| installations | 4 | 2 | 2 | 1 | 0 | 0 |
| mail | 12 | 10 | 0 | 1 | 1 | 1 |
| organizations | 7 | 3 | 2 | 0 | 0 | 0 |
| profile | 21 | 20 | 1 | 0 | 4 | 2 |
| projects | 40 | 28 | 1 | 0 | 1 | 4 |
| public | 10 | 10 | 0 | 0 | 0 | 0 |
| pull-requests | 19 | 15 | 2 | 1 | 0 | 2 |
| release | 4 | 4 | 0 | 0 | 0 | 1 |
| sessions | 287 | 164 | 22 | 27 | 1 | 7 |
| tasks | 99 | 65 | 7 | 3 | 3 | 8 |
| telegram | 14 | 11 | 2 | 0 | 1 | 1 |
| whatsapp | 34 | 27 | 2 | 1 | 3 | 3 |
| **Total** | 1292 | 912 | 86 | 54 | 33 | 78 |

**Final verification, 22 December.** The full web app, browser kit and consumer suites passed 2,669 tests across 385 files. The frontend structure check passed across two apps and 42 packages. The strict compiler check passed. The test environment warned about unavailable canvas rendering. Visual conclusions need separate browser checks.

## Evidence and limits

| Measurement | Result and interpretation |
| --- | --- |
| Revision | The web and API reviews use the same final revision. Paths below refer to that snapshot. |
| Existing tests | Web app 1,586 in 234 files, browser kit 316 in 58 files, consumer 767 in 93 files. Temporary reproductions are excluded from these totals. |
| Targeted observations | Controlled checks covered refresh and write ordering, launch readiness, selection, daylight-saving boundaries, calendar identity, empty reads, gateway errors, Gmail dialog reopening, stale page ranges and keyboard ownership. These checks verified the current behavior. The proposed acceptance cases describe the intended behavior. |
| Architecture and build | All 47 tasks selected by the repository architecture command passed with Node 24 and Go 1.26.11. The web production build passed. Biome checked 2,439 files. The structure suite passed 47 checks. |
| Frontend delivery | First load measured 425.6 KB gzipped against a 430 KB budget, leaving 4.4 KB. The compiler reported 2,018 compiled files and zero diagnostics. The design lint command passed with warnings. These results establish a build baseline. They do not measure interaction latency on a user's device. |
| Browser check | With the API unavailable, the built console at `/login` showed a connection problem and retry action at 390 and 1,440 CSS pixels with no horizontal overflow. Authenticated findings below come from source and component tests. A full authenticated visual walkthrough, assistive-technology session and live backend race test remain unverified. |

## 1. User-visible findings

### Profile · a refresh can erase unsaved typing

**Observed.** The saved name was Sam West. Changing first name to Draft updated the input. Supplying new profile props for Sam East reset the first-name input to Sam. This happens when the upstream values actually change. A rerender with identical values is a different case. The parent supplies the server values together and React Hook Form receives them through its reactive `values` option. [Profile form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/profile/forms/profile-form.tsx) · [Profile name section](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/profile/sections/profile-name.tsx)

**Proposed behavior.** Track the saved record and the user's edits separately. A same-person refresh can update untouched fields. Preserve dirty fields and reconcile them explicitly on successful save or Discard. If the record identity changes, reset to the newly selected person. If another writer changed the same field, preserve the draft and decide how to communicate the conflict before adding silent overwrite behavior.

**Acceptance.** With first name dirty, change the supplied last name. The draft stays visible, the clean field shows its new value and Save stays available. A rejected save keeps the draft. A successful save adopts the server's normalized response and clears dirty state. Discard restores the latest saved values. Test focus and the controls with the compiler enabled.

### Pull Requests · an older watch request can reverse the displayed choice

**Observed.** Click an unwatched repository twice while the first write is pending. The component submits watch and unwatch. Return the first refreshed watch state and settle the first mutation. Its callback deletes the optimistic map entry for that repository, so the row becomes checked while the second request is still outstanding. The test drove the component and the callback order directly. The eventual server result under real network reordering is a separate question. [Watch picker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/pull-requests/sections/watch-repository-search.tsx) · [Mutation hook](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/pull-requests.queries.ts)

**Proposed behavior.** Serialize writes per repository while accepting the latest desired value. Keep other repositories independently clickable. Record the last confirmed state and the latest desired state. An acknowledgement can advance the first and clear the pending indicator only if the two agree. If the latest write fails, restore confirmed state and show the failure. A simple per-row pending lock is also viable if the intended UX permits a single outstanding click.

**Acceptance.** Exercise watch → unwatch and watch → unwatch → watch with deferred responses and cache refreshes. The latest pending choice remains visible. After settlement, a fresh read matches the last acknowledged intent. Two different rows proceed independently. A failed operation leaves an actionable error.

### Sessions · a failed host lookup leaves Continue disabled without an explanation

**Observed.** From an eligible cloud session, return a first-read error from `useHosts`. The Continue button is disabled, the host picker is absent, and the component renders no error alert. Its visible alert reads the *create* mutation. Retrying creation cannot help a person who has not yet been able to choose a host. [Continue on host](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/session-cloud-continue.tsx) · [Selection rules](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/lib/cloud-continue.ts)

**Proposed behavior.** Render first-load, lookup failure with Retry, loaded with zero online hosts, and loaded with eligible hosts as separate states. Keep an existing list visible with a refresh-failure message when appropriate. Recheck that the explicitly picked host is online before submitting. Currently an explicit pick is retained if its ID still exists, even after its online flag changes.

**Acceptance.** Fail the initial host read, retry, return one online host, and submit successfully. Take a previously selected host offline while the picker is open. Prevent accidental submission to that host and make any fallback visible. Preserve the existing idempotency key semantics when retrying the same create request.

### Automations · the one-time schedule can default to the wrong date

**Observed.** `withFrequency` defaults a missing date from `localDate(now + 86_400_000, timezone)`. In New York at 23:30 on March 7, 2026, it selects March 9. At 00:15 on November 1, 2026, it selects November 1. The next local calendar dates are March 8 and November 2 respectively. The existing ordinary-date test passes. [Draft construction](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/lib/automation-draft.ts) · [Existing tests](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/__tests__/automation-lib.spec.ts)

**Proposed behavior.** Resolve today's plain date in the schedule's zone and add one calendar day. Keep an explicitly selected date when switching frequency. This is a concrete consumer for the calendar-day operation discussed in the API review. An elapsed-duration helper still suits timeout and retention policies.

**Acceptance.** Cover both examples, an ordinary UTC day, month and year rollover, and an existing date that survives switching back to one-time. Assert the displayed date and the submitted date.

### Bots · the activity panel announces empty before its reads complete

**Observed.** Open Activity with no conversation data yet and both follow-up and routine queries pending. The two missing collections become empty arrays and the panel shows its empty-feed message. A later successful result can immediately replace that message with work. The panel already handles errors and can preserve independently available rows. [Activity panel](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/bot-activity-panel.tsx) · [Conversation read](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/bot-chat.queries.ts)

**Proposed behavior.** Show available sections independently. Reserve the overall empty message for a successful, complete empty result. The conversation hook currently returns data or null, which conflates several states for consumers that need to assert completeness. Expose read status at the appropriate owner or pass the parent's established readiness into this presentation.

**Acceptance.** Hold both supporting reads open, resolve them in both orders, and fail each independently. A slow section must never erase a successful one. A global empty message appears only when all required reads support it. Opening and closing the adjacent feed still restores focus to its opener.

### Artifacts · an empty cached result hides a failed refresh

**Observed.** Render `ArtifactGallery` with an earlier successful empty array and a new read error. The first-use empty message appears alone. The empty branch returns before the error alert that is rendered for a nonempty collection. Initial Suspense failure is already handled by the enclosing screen. [Artifact gallery](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/artifacts/sections/artifact-gallery.tsx) · [Artifacts screen](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/artifacts/screens/artifacts.tsx)

**Proposed behavior.** Have the gallery own one refresh-status region across the empty, filtered-empty and populated branches. Keep earlier data visible and identify its freshness. Preserve the separate first-load failure boundary.

**Acceptance.** Verify initial failure, successful empty load, background failure after empty, and background failure after populated. Only a successful read establishes current emptiness. Clearing a filter restores results and preserves selection rules.

### Calendar · simultaneous schedule entries receive the same identity

**Observed.** Give an automation two schedule triggers at 09:00 UTC on the same day. The projection emits two rows with the same `automations:<id>:<instant>` key because trigger identity is omitted. The calendar promotes the key to entry ID and builds a map by that key. The probe verifies the collision. The two entries currently open the same automation. No incorrect navigation was observed. [Item projection](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/lib/calendar-items.ts) · [Calendar surface](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/sections/calendar-surface.tsx)

**Recommendation after checking the scheduler.** Use trigger and scheduled instant for occurrence identity, with the automation ID retained for navigation. Validate the nullable consumer ID case. The scheduler evidence is in the closing review above.

**Acceptance.** Two distinct schedules that coincide today and diverge tomorrow produce the agreed visible count on both days. Every rendered entry has a unique ID and opens the correct automation. Refreshing or reordering triggers preserves identity.

### Analytics · the Models skeleton omits an entire loaded panel

**Source observation.** The pending page declares token and cost charts, followed by a table placeholder. The populated page inserts a full-width cache-hit chart between those charts and the table. On a populated load the table moves down by an entire region. The markup establishes the mismatch. Its pixel distance and frequency in production were not measured. [Pending Models screen](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/screens/analytics-models.tsx) · [Loaded Models view](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-models.tsx)

**Acceptance.** Hold the Models query pending, then resolve populated data. At narrow and wide widths compare the order of titles, chart regions and table. Preserve the two-column charts and reserve the full-width panel. Use a pending composition with named children or a shared layout where needed. A third title in the existing two-column array could still give the wrong shape.

## 2. Decisions from the original feedback

| Question | Proposed convention | How to verify it |
| --- | --- | --- |
| Are we using the design system properly? | Keep visual primitives, semantic roles, keyboard behavior and theme tokens in design-system/web. Use frontend/web for browser interaction shared across features. Keep product data and navigation with the feature. | For each promotion, identify actual callers and render with plain props in the showcase. A design-system component should work with no router or product query provider. |
| Should chat have design-system components? | It already has transcript, composer, header, work, status, decision and trace components. Inventory these before adding one. Keep bot approval commands, session replay and account queries with their owners. | Render one bot conversation and one session using the same candidate primitive. Exercise long text, streaming content, keyboard operation and empty content. |
| Are there too many skeletons? | Keep feature-specific skeletons when the loaded screen has a distinct shape. Reuse shared rows, panels, tile frames and spacing. Treat each skeleton as a second state of the same view. | Hold the query pending, compare with populated data at two widths, then force failure. Keep headings and focus stable. Watch for both missing and invented regions. |
| Is QueryState a good composition pattern? | Yes. Make the smallest independently retryable read its boundary. Keep first-load failure distinct from refresh failure. Use an overall empty state only when the reads establishing it are complete. | A failing tools table leaves surrounding analytics available. Retry reloads that table. The production scan found 78 files rendering a QueryState boundary. The number cannot establish correctness. |
| Should chart logic become hooks, classes or utils? | Use a named pure function for deterministic input → data transformations. A hook is justified by a subscription, interaction or lifecycle. A class needs state or invariants with an actual lifecycle. | Test the transformation with plain arrays. Changing locale or sorting order should not need React rendering to test the underlying calculation. |
| How can we reduce nested ternaries objectively? | For JSX props, reject new conditionals nested within another conditional branch. Allow one straightforward binary display choice. Prefer an exhaustive switch over a known status when several props depend on the same status. | Add a failing nested example and a passing simple expression. A TypeScript syntax-tree scan found 13 production feature TSX files with direct conditional chains at least three levels deep. Baseline first. |
| Is component hierarchy clean? | A screen composes independently meaningful regions. A section owns a read or a workflow. A leaf takes the data it displays and emits intent. Extract where ownership or state transitions become clearer. | The name, props and fixture should explain why each extracted unit exists. Reject wrappers that only forward identical props without owning layout or behavior. |
| Should there be another component kind like dialogs? | Group independent tables, forms and dialogs when there are several. Keep fields, menus, rows and skeletons beside their owner. Subdivide a complex capability when the child family has its own contract. | Pilot owner-based grouping in Automations, then verify the same rule in Bots. The contributor should be able to predict where a composer mutation, presenter and regression test belong from one documented example. |
| Are forms uniform? | Share Zod field constraints and the translated resolver. Allow local view schemas where text inputs have meaningful intermediate states. Specify save, discard, refetch and late-server-error behavior in addition to validation. | Use the same interaction matrix for two real forms. Test edited fields during a refetch, an invalid server response, an in-flight save, and deliberate clearing of an optional field. |
| Should comments be pruned? | Keep a comment when it explains a surprising constraint, unit, ordering dependency, focus rule or lifecycle choice. Remove prose that only describes the following JSX. | Compare the comment on BotsNoBots with the focus-restoration comment in BotChat. Deleting the first loses little. Deleting the second hides why a visually closed panel stays mounted. |

### Component readability · review by example

**Reference.** AiToolsBreakdown makes the retry boundary visible in JSX. The reader can identify the panel, placeholder, failure and loaded table in render order. Use this example when a panel owns a separately retryable read. Show a stale refresh error alongside usable data where the query supports it. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-tools-breakdown.tsx)

**One display decision.** AiLimits branches on pace status separately for the value and detail of its runs-out tile. Derive the pair together in an analytics-local runsOutTileText function. Keep one case for each status plus the absent-data case. Check ranOut with and without a timestamp and runsOut with a missing timestamp. These cases have different copy today. The component then renders one tile using the two named outputs. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-limits.tsx)

**One chart projection.** AiLimitWindow ranks rows by peak usage, picks three accounts, aligns series with points and computes ticks before rendering. A pure buildLimitWindowChart function can return accounts, series, points and ticks together. Keep the localized reset notes in the view. Examples for the projection should cover a missing observation versus a genuine zero, ranking, and a peak above 100. Keep this computation in Analytics while the inputs and output are specific to this report. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-limit-window.tsx)

**Give rendering a UI name.** BotsAutomations defines label(row), but that callback actually chooses a navigation destination and renders a target badge. Give that responsibility to AutomationRunLabel beside the report. Preserve the current outcomes for a deleted automation, a bot with a bot ID, and the fallback automation route. The existing calendarBars already handles time bucketing. The three translated series definitions can stay inline. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/bots-automations.tsx)

**One failure selection.** BotComposer picks the alert error in send, cancel, command order. Its fallback text picks send, command, cancel. If cancel and command errors coexist, the fallback describes a different action. Select the error and fallback together in one ordered decision. Verify simultaneous errors and dismissal. This is a source-level inconsistency; the review did not reproduce simultaneous failures interactively. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/bot-composer.tsx)

**Branch on the existing type.** PlaceSelect already has a Pane union. Resolve the visible list with one switch over its four kinds and handle the hosts/cloud tab inside root. Keep search, empty copy, rows and loading together for each case. Leave focus and keyboard transitions in the picker. A file-length limit would miss the specific difficulty: verifying that each pane returns a coherent set of props. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/components/place-select.tsx)

**Choosing a React abstraction.** Keep a single local display choice inline. Use a plain function for a calculation over arguments, a component for an identifiable piece of UI, and a custom hook for an interaction or subscription that spans renders. Review a proposed hook by tracing its start, success, failure and cleanup wherever applicable. Hook count alone says little about those responsibilities.

In BotComposer, capturing the outgoing text and images, clearing the draft, sending, and restoring the correct payload on rejection form one submission lifecycle. A candidate useBotMessageSubmission should pass the case where a person types a second draft before the first send fails. Keep keyboard dispatch order visible where paste, suggestion, menu and history compete for a keystroke. A wrapper that merely collects the existing hooks leaves that ordering and ownership just as hard to follow.

**Profile as a draft-ownership example.** The query owns the latest saved profile. The form owns the editable fields. Save availability follows the form’s dirty and pending flags. The existing form disables inputs during submission. Discard resets to the latest values supplied by the parent and clears mutation feedback. Keep those actions visible in the form.

Use field-level reconciliation for a same-person refresh. Start with Sam West, type Draft in first name, then receive Sam East. The proposed display is Draft East, with Save available. Discard should now produce Sam East. On a rejected save, keep the draft available for correction. On success, use the normalized profile returned for that save as the clean baseline. Switching to another person starts a fresh draft. A same-field conflict keeps the local edit visible; the conflict presentation remains an open product decision.

Proposed lint pilot. Flag a conditional expression nested in either branch of another conditional in TSX, including expressions assigned before JSX. Keep simple binary choices valid. For the change review, require a passing and failing fixture, record existing violations, and compare the affected component before and after the edit. Review data shaping, naming and extraction using concrete behavior cases. A helper should let the reader name a decision or test a transformation without mounting the screen.

### A practical boundary for analytics

**Keep the shape of AiToolsBreakdown.** The outer component renders the panel title and owns its loading and failure regions. The table child reads the page it displays. A deferred page can remain visible during navigation. A reader can see which part can fail and where Retry will appear. Use this as the example in the architecture documentation. [Tools breakdown](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-tools-breakdown.tsx) · [Table](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-tools-breakdown-table.tsx)

**AiLimitWindow.** The current render chooses the axis label, repeatedly calculates peaks inside a sort comparator, takes three accounts, assigns tones, builds points and chooses tick values. Keep chart tones, translated account names and label formatting with the web presentation. Put ranking, tie handling and gap preservation in a pure function. Calculate a peak once per account. A missing measurement must remain a gap in the plotted series. Define how to rank an all-missing account against a genuinely measured zero. If another platform needs this ranking, promote that function to the product package. [Limit window](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-limit-window.tsx) · [Gap handling](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/lib/ai-figures.ts)

**AiLimits.** The output value, detail and associated styling branch on the same pace status. Build one presentation result for the tile. Use the existing status type and translation keys. Cover runsOut with and without a timestamp, ranOut with and without a timestamp, doesNotRunOut, notMeasured with a gap reason, and absent pace. The proposed function accepts an explicit formatting callback or returns structured values for the caller to translate. Adding a status should require updating one exhaustive decision. [Limits](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-limits.tsx)

**BotsAutomations.** The component totals dispatched, skipped and failed runs, derives a percentage, assembles translated skip details and builds links to two different destinations. Calculate the counts and shares together once. Give the name and destination to one feature-local link component that handles deleted, bot and automation targets. Keep chart construction visible in the section. Fixtures should cover a deleted row, a bot with an ID, a bot without an ID, an ordinary automation and zero runs across all rows. Preserve the existing fallback destination until the product contract specifies another. [Automation breakdown](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/bots-automations.tsx)

### React organization in practice

The sources agree more closely on keeping related changes together than on a standard directory tree. These are architecture guides and selected production examples, not a survey of adoption.

| Source | What it actually recommends or does |
| --- | --- |
| React | Name a custom hook for its behavior. Calculate render data directly and handle user actions in event handlers. Use effects for synchronization with external systems. These criteria tell us when to extract React logic. [Custom hooks](https://react.dev/learn/reusing-logic-with-custom-hooks) · [Effects](https://react.dev/learn/you-might-not-need-an-effect) |
| Redux | Colocate a feature’s state logic with its UI. Its single-slice convention is specific to Redux. The placement principle also works with our query layer. [Redux style guide](https://redux.js.org/style-guide/#structure-files-as-feature-folders-with-single-file-logic) |
| Bulletproof React | Allows feature-local hooks and utilities directories where needed, plus shared hooks. Recommends composing independent features at the app layer. [Project structure](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) |
| Feature-Sliced Design | Names slices by product meaning, gives each a public API, and favors segment names describing purpose. Its import rules constrain relationships between layers. [Slices and segments](https://feature-sliced.design/docs/reference/slices-segments) · [Layers](https://feature-sliced.design/docs/reference/layers) |
| Grafana and NEAR Mobile | Grafana’s dashboard snapshot renderer imports expiry options from a named sibling and visual controls from its UI kit. Peersyst’s signer imports a wallet-owned selector and wallet-state hook. These illustrate local helpers and deliberate domain reuse under different import policies. [Grafana renderer](https://github.com/grafana/grafana/blob/7eebc8724258823de6726fc8b64567ebb24e7a68/public/app/features/dashboard-scene/sharing/ShareSnapshotTabRenderer.tsx) · [Peersyst selector](https://github.com/Peersyst/near-mobile-wallet/blob/35e4ec50f45707a439a357ff393f3ecde3ac36d5/src/module/signer/containers/SignerWalletSelector/SignerWalletSelector.tsx) |

**Placement policy for the pilot.** A private UI hook or pure helper starts beside its workflow. Use a descriptive filename. When a second workflow consumes it, trace the imports to find the smallest owner that can expose its contract. A route-backed search belongs to the app’s product module, browser-only reusable behavior belongs in the platform kit, and portable product queries belong in the consumer package. Compose independent product screens at the route. Keep the existing cross-feature restriction during the directory pilot. A need for a new cross-module UI entry deserves its own evidence and import fixture.

**Correction to the Runs example.** Two routes validate their search with runsSearchSchema, and both overview and detail code use useRunsFilters. The target should expose runs-search.ts and use-runs-filters.ts from an Automations-owned runs directory, alongside a table entry if appropriate. Table rows and rendering details can remain private. By contrast, composerTopOf is a presentation calculation whose known production callers are inside the bot composer workflow. Place it beside that composer. [Runs hook](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/hooks/use-runs-filters.ts) · [Runs route](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/routes/_authenticated/automations/runs.tsx) · [Composer calculation](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/lib/composer-top.ts)

**Review and lint.** Enforce private imports, package direction and hook call rules. Align the current path-based effect lint with owner-local hook files before moving them. Use source review for semantic questions, such as whether a hook represents a resource lifecycle or whether a transformation can be exercised as a plain function.

### Four production React codebases

This comparison traces source imports at four pinned revisions. Bluesky and Uniswap Mobile have Expo app configuration and EAS builds. Expensify supplies a React Native example using Expo dependencies. Cal.com supplies a React web booking workflow. The comparison covers file placement and ownership. It makes no performance claims.

| Project and interaction | Observed design | Proposal for this repository |
| --- | --- | --- |
| Bluesky · recover a draft | The composer has a drafts directory with its own UI, queries, storage and tests. The query code imports one storage interface. Native uses Expo FileSystem and the web implementation has a matching file with a web suffix. [Queries](https://github.com/bluesky-social/social-app/blob/e7fde459877f5c3c8406e9872682076a9f609279/src/view/com/composer/drafts/state/queries.ts) · [Native](https://github.com/bluesky-social/social-app/blob/e7fde459877f5c3c8406e9872682076a9f609279/src/view/com/composer/drafts/state/storage.ts) · [Web](https://github.com/bluesky-social/social-app/blob/e7fde459877f5c3c8406e9872682076a9f609279/src/view/com/composer/drafts/state/storage.web.ts) | Give drafts a subdirectory when restoring text, attachments and pending submissions becomes a separate concern. In this monorepo, keep browser and Expo adapters in their existing platform packages. Share the draft reconciliation rule when both clients need it. |
| Expensify · delete a report item | The delete action imports its modal hook from the report page and user details from an app-wide hook. It imports the expense operation separately. [Delete action](https://github.com/Expensify/App/blob/7fed27f83ca705430bb39d91b6c3b4785f15c651/src/pages/DynamicReportDetailsPage/ReportDetailsDeleteAction.tsx) | Keep confirmation state with the interaction that opens it. The product layer owns the operation. Two launch points alone do not justify promoting the modal state. |
| Uniswap · open and submit a swap | The Expo modal mounts WalletSwapFlow. The shared button has a sibling action function and a private hooks directory containing 18 production use-prefixed TypeScript files, including separate text, color and disabled decisions. [Mobile modal](https://github.com/uniswap/interface/blob/675b2c959406a7b92ba025888fe19bd09c9b7dfe/apps/mobile/src/app/modals/SwapModal.tsx) · [Button](https://github.com/uniswap/interface/blob/675b2c959406a7b92ba025888fe19bd09c9b7dfe/packages/uniswap/src/features/transactions/swap/components/SwapFormButton/SwapFormButton.tsx) | Keep the platform entry thin. Where one decision sets a label, explanation and eligibility, derive those outputs together. Use the same result for keyboard and pointer submission. |
| Cal.com · initialize booking | The booking form hook consumes a local initial-values hook with its own tests. The booking workflow also owns named date utilities. [Form](https://github.com/calcom/cal.com/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/packages/features/bookings/Booker/hooks/useBookingForm.ts) · [Initial values tests](https://github.com/calcom/cal.com/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/packages/features/bookings/Booker/hooks/useInitialFormValues.test.ts) | Treat opening a draft, refreshing its source and changing records as separate test cases. Keep deterministic conversions callable with plain inputs. |

**Directory decision.** Use a named workflow as the first boundary. A private hook may sit directly beside its component. A local hooks directory is useful when several hooks support the same workflow and all have the same visibility. Split out a named subworkflow first when some of those files change together independently. For example, a rule about restoring a failed message belongs with drafts or submission, while focus belongs to the composer. For shared logic, identify the actual consuming views and the narrowest owner that can serve them. Check import direction and private entry points mechanically.

### Ten more React Native and Expo projects

I traced one interaction or component per repository at the linked revision. Nine are application codebases with Expo dependencies and the tenth is Expo’s own component showcase. Some applications use Expo modules inside a native project. Expo Router and EAS are separate choices. This is a source comparison of selected workflows. Runtime behavior and maintenance costs were outside this comparison.

| Project | Source evidence | What to use here |
| --- | --- | --- |
| [Rocket.Chat](https://github.com/RocketChat/Rocket.Chat.ReactNative/blob/69a5449809c7211b8b4aca1c471413484a28454e/app/containers/AudioPlayer/hooks/usePlaybackClock.ts) | AudioPlayer calls usePlaybackClock and useAudioWaveform. The clock hook imports frame advancement, seek and pause calculations from playbackClock.ts. The directory includes clock tests. | Keep a resource subscription in a hook. Put the calculation it drives in a named sibling that tests can call directly. |
| [Mattermost Mobile](https://github.com/mattermost/mattermost-mobile/blob/f6a0141aa843653450ed83f7396d3999a6600eb9/app/screens/gallery/pager/pager.tsx) | The gallery pager imports tap, pager-pan and lightbox-pan hooks from gestures/ and reads shared values from context/. | A subdirectory can name a single interaction family. Put keyboard, pointer or drag behavior together when those handlers arbitrate the same interaction. |
| [Streamyfin](https://github.com/streamyfin/streamyfin/blob/7933b6783f8f8ff34e752f754ab7cc3f9b6d72ac/components/video-player/controls/Controls.tsx) | Player controls combine local chapter navigation, slider and remote-control hooks with application-wide settings and playback hooks. The player also has TV-specific controls. | Use a workflow-local hooks/ directory for several collaborators with the same scope. Share the playback service independently of the controls. |
| [Audius](https://github.com/audiusproject/apps/blob/2f108541cf8794e52aa8c041240d18fbc37841a9/packages/mobile/src/components/comments/CommentDrawer.tsx) | CommentDrawer imports gesture and scroll handlers next to the drawer, header, thread and form. Android Back handling comes from an app hook. | Keep the local gesture hooks with the drawer. Reusable platform behavior has a separate owner. |
| [OneKey](https://github.com/OneKeyHQ/app-monorepo/blob/d226859742be940058731355e47928438af03e04/packages/kit/src/views/Setting/pages/Notifications/NotificationsSettings.tsx) | Notification settings uses a neighboring push-settings hook and row component, kit navigation and a shared function that builds the next settings value. | Separate navigation, local subscription behavior and portable rules. A shared product rule can move to a package while the screen stays local. |
| [Rainbow](https://github.com/rainbow-me/rainbow/blob/cac28b278935982d5f86420dee4c2be15774a21a/src/__swaps__/screens/Swap/hooks/useSwapTokenSearchV2Results.ts) | The swap search hook retains the most recent response with its chain ID. Its failure path checks that identity before reusing a result. | Define which changes invalidate retained data. For our pickers, test account or project switches during a failed search. |
| [MetaMask Mobile](https://github.com/MetaMask/metamask-mobile/blob/c45c204dc439236acd74fad8713ca86101e5db97/app/component-library/components-temp/AnimatedAmountDisplay/AnimatedAmountDisplay.tsx) | AnimatedAmountDisplay imports useBlinkingCursor from its own directory. Both the component and the hook have tests beside them. | A component-private hook can live beside its component. Promote it only when another owner requires the same behavior. |
| [Folo](https://github.com/RSSNext/Folo/blob/0da9abaa2eb88e354ba5ddb927631f4ac3592496/apps/mobile/src/components/ui/qrcode/QRCode.tsx) | The mobile QR component imports useQRCodeData, a local adapter, constants, types and SVG pieces. The QR directory carries its own license. | Treat this as a self-contained control example. An independent rendering control can own an adapter without creating app-wide folders. |
| [Jellyfin Expo](https://github.com/jellyfin/jellyfin-expo/blob/8f7540917d6157159edde7052c950df7a916e213/features/downloads/hooks/useDownloadHandler.ts) | This older Expo 46 application groups downloads into components, hooks, utilities, constants and types. Its download hook uses Expo FileSystem plus local profile and file helpers. | Use the feature as the scope for technical folders. A single helper can start beside the hook. This example offers historical structure evidence. |
| [Expo’s native component showcase](https://github.com/expo/expo/blob/ca93f6f7c8ca1d98c9cbb339624954f2bf50678a/apps/native-component-list/src/screens/BlurView/BlurViewAnimatedScreen.tsx) | The BlurView screen imports a local BlurViewWithControls and a shared BodyText. Its screen directory also contains a slider and animation hook. | The showcase illustrates small component boundaries. A complete screen can own several private controls while sharing common typography. |

**Small-app check.** Habit Tracker Oji uses Expo Router. Its home route reads the habit store, which coordinates repository operations, date calculations and widget synchronization. Start small with a route, a named interaction, and plain functions for day and streak decisions. Split out a widget adapter when the same action can originate outside the app. This extra public example is separate from the ten because I could not verify a project license. [Home screen](https://github.com/acrulopez/habit-tracker-oji/blob/14abecc7898bd6f8d48585cbd98190f69409b519/app/index.tsx) · [Habit store](https://github.com/acrulopez/habit-tracker-oji/blob/14abecc7898bd6f8d48585cbd98190f69409b519/src/store/useHabitStore.ts)

**What this changes for Oppenheimer.** Preserve the named workflow as the ownership boundary. Use either a direct sibling or a nested technical folder according to the existing repository rules. For a uniform pilot, keep hooks in the nearest workflow’s hooks/ directory so the current effect lint continues to recognize them. Use a named TypeScript file for each cohesive calculation. Reserve lib/ for related plain helpers under the same owner. The flat structure checker will need a scoped change to allow nested workflows.

```text
bots/composer/
  bot-composer.tsx
  hooks/
    use-composer-focus.ts
    use-bot-message-submission.ts
  lib/
    composer-top.ts
    message-readiness.ts
```

**Check the boundary with a real change.** If sending fails, the submission hook should identify the attempted send, restore its attachments, and preserve newer typing. The readiness calculation should return the reason submission is blocked for both keyboard and button callers. Test that calculation with plain inputs. The component shows the result and dispatches input. An import from another workflow into the private submission hook should fail. A caller that needs to prefill a draft uses the supported draft operation.

### What belongs in lib

The current web tree contains 218 TypeScript files directly under module lib directories across 17 modules. Sessions has 76 and Bots has 56. This inventory covers every filename. The behavior comparisons below come from targeted source inspection. Treat lib as a place for named, non-React code at a specific owner. The folder itself grants no permission to depend on other modules.

| When the code does this | Placement and review example |
| --- | --- |
| Computes a presentation decision | Keep a plain function with the view. composerTopOf decides which notice wins when queue, key, command, goal and loop states overlap. Test precedence with input objects. [Composer decision](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/lib/composer-top.ts) |
| Coordinates a React subscription | Give it a use-prefixed hook under the owning workflow. Let the hook bind the external resource to React and return the cleanup. Pure calculations it calls can live in lib. [Composer focus](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/hooks/use-composer-focus.ts) |
| Maintains an invariant across calls | A class is justified when each instance needs its own history. EchoLatency tracks the last output and a bounded sample window across sent and received events. Keep its explicit clock input for deterministic tests. [Latency model](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/lib/echo-latency.ts) |
| Repeats browser machinery across modules | Bots and Sessions independently implement unread membership, same-tab updates, cross-tab storage events and listener teardown. Put a small observable stored-ID collection beside storedList in frontend/web. Keep each existing storage key and its mark-on-open policy in the module. [Bots](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/lib/bot-unread.ts) · [Sessions](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/lib/session-unread.ts) · [Web kit](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/platform/lib/stored-list.ts) |
| Copies fields with identical names and meanings | Telegram and WhatsApp both map hosts to id, name and online. WhatsApp even projects the entire list before finding one name. Use the existing host list directly for that lookup. A picker that needs a narrower contract can accept a readonly array of the id, name and online fields selected with TypeScript Pick. Preserve explicit projection at serialization boundaries. [Telegram](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/telegram/lib/telegram-hosts.ts) · [WhatsApp](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/whatsapp/lib/whatsapp-hosts.ts) · [Lookup](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/whatsapp/sections/whatsapp-number.tsx) |
| Defines a product operation or contract | Put portable product behavior and server access in frontend/consumer, application-independent kernel services in frontend/core, and shared wire schemas in shared. A local form can compose shared constraints with UI-only draft values. [Project draft](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/lib/project-draft.ts) |

**Naming and enforcement.** Prefer names that describe what changes together, such as composer-top.ts, project-draft.ts and echo-latency.ts. Reject new generic helpers.ts and utils.ts files in workflow lib directories. Enforce JSX and React hook placement through the existing structure and lint checks when the layout changes. Keep decisions about reusable semantics in review. Two copies of an identity projection can disappear entirely. Two independent copies of a browser subscription need one tested owner.

**First extraction to verify.** For the unread stores, test both existing keys with previously stored IDs, simultaneous subscribers, same-tab writes, other-tab storage events, account switching, write failures and final unsubscribe. A mark for one collection must never change the other. Validate the existing package primitive before introducing a new abstraction.

### State ownership and reset rules

Decide which value is authoritative, what identifies it and when it expires. Choose the narrowest owner that can satisfy those requirements. The table describes the proposed contract. Linked code shows the existing mechanisms.

| Question | Owner | Example and reset rule |
| --- | --- | --- |
| Can existing inputs answer it? | Plain calculation during render | Compute the selected count from IDs. Derive Save availability from dirty, valid and pending state. There is no second value to reset. |
| Does it belong to one temporary interaction? | Local React state, lifted to the nearest common parent when needed | An open picker and its search text belong to that picker. Closing clears the temporary search. A reducer helps when several transitions change related values together. |
| Should a copied link recreate this view? | Validated router search | Runs status, range and page belong to the URL. Changing status resets page. A new search can replace the current history entry. [Runs filters](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/hooks/use-runs-filters.ts) |
| What did the server last confirm? | TanStack Query through the product hooks | Identify a page by scope and filters. Keep loading, failed refresh and empty results distinguishable. Account-scoped persistence applies to the configured subset. [Query provider](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/providers/query-provider.tsx) |
| What is the user editing? | React Hook Form for a structured draft | Profile refresh can update untouched fields. Preserve dirty fields. Discard uses the latest saved profile. A confirmed save establishes a clean baseline. [Profile form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/profile/forms/profile-form.tsx) |
| Do descendants need the same dependency? | Context provided at the common owner | The Inbox route supplies embedded chat renderers. Context carries them to nested cards. The owning chat still manages its stream. [Inbox slots](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/inbox/hooks/use-inbox-slot.ts) |
| Can independent callers update it while the editor is absent? | External store with a narrow subscription | A routine editor can fill a draft. The composer subscribes by bot ID. Persist only the parts that should survive a reload, with the appropriate account scope. [Draft subscription](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/hooks/use-bot-draft.ts) |

**Worked example · repository watching.** A row has a confirmed value from the repository query and a desired value after a click. The picker currently deletes the pending choice by repository key whenever a write settles. Watch followed quickly by Unwatch can therefore show Watch again. Keep one in-flight write per repository. If the desired value changes during the write, show the latest choice immediately and compare it with the acknowledgement before sending another write. Other repositories remain independent. [Watch picker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/pull-requests/sections/watch-repository-search.tsx)

**Acceptance.** Start unchecked, click twice, acknowledge the first write and verify the row still looks unchecked. If the second succeeds, the row stays unchecked. If it fails, restore the last confirmed value and show the error. A third click back to the first requested value before the first acknowledgement should require only one successful write. Test a second repository concurrently. These are proposed checks for implementation.

### Separate milestone · effect-free web product code

**Target.** Ban direct useEffect and useLayoutEffect in production apps/web code, including custom hooks. Include useInsertionEffect in the restriction. Use named APIs for the external resources that require synchronization. Lauren Tan describes a CI-enforced ban in Dune. The scope and implementation below are recommendations for this repository. [Interview transcript](https://mikesblogdesign.com/grokbotteam/) · [React synchronization guidance](https://react.dev/learn/synchronizing-with-effects)

**Baseline.** At the reviewed revision a TypeScript call scan found 67 useEffect calls and four useLayoutEffect calls across 54 web files. Sessions accounts for 37 and Bots for 17 of the combined 71 calls. The web platform kit has another 32 and the web design system 24. Record these separately to catch displacement. The product consumer package has eight useEffect calls and is a separate follow-up scope. Biome currently restricts named React imports with exceptions including hooks directories. [Current rule](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/biome.json)

1. **Freeze growth.** Inventory existing sites by file, symbol and purpose. Fail new direct imports and calls in web product code, including aliases, namespace access and re-exports. Test the rule against a renamed import, React.useEffect, a custom hook and an allowed platform implementation. Retire each baseline entry when its caller migrates.
2. **Remove redundant synchronization.** Compute derived values in render, handle user actions in handlers, reset on record identity changes, use product queries for remote reads and useSyncExternalStore for stores with a subscription and stable snapshots.
3. **Prove the platform interface.** Start with object URLs. The web kit owns creation and revocation as the blob changes or the view unmounts. The bot UI supplies the blob. Test replacement, removal, unmount and development remount. Reject general callback wrappers that merely rename useEffect. [Current hook](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/hooks/use-object-url.ts)
4. **Tackle the terminal last.** Keep session identity, retry policy and chat decisions with Sessions. Give the browser adapter responsibility for attaching, detaching and disposing the live resource. Test a development remount, reconnect, switching sessions, switching the chat overlay and closing the pane. Verify one live subscription per intended owner and cleanup after release. [Terminal lifecycle](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/hooks/use-terminal.ts)
5. **Exit criteria.** Zero direct production app sites, zero baseline exemptions, no generic escape hook. Each new platform effect names its external resource and has a cleanup or synchronization test. Run architecture, structure, unit, render-budget and authenticated terminal checks before closing the milestone.

### TanStack Query conventions

Keep queries under the business owner in frontend/consumer. The route chooses the requested view. The product hook defines the read and its cache identity. The component presents the result and retry controls.

| Decision | Reference pattern and acceptance case |
| --- | --- |
| Cache identity | Runs uses the same filter for its list key and API request. Separate list, walk and history entries preserve distinct result shapes. Switch project, page and date range independently and check which cached answer returns. [Keys](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/automations.keys.ts) |
| Multiple consumers | Settings and the watched count share useWatchedOptions. The count selects the first page’s server total. Preserve one definition for consumers of the same read. Verify a total larger than the loaded rows. [Watch queries](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/pull-requests.queries.ts) |
| Pagination | Numbered pages support direct navigation. Growing lists use loadMoreOf to deduplicate by stable identity and expose separate next-page and refresh errors. Search pickers may cap matches when the UI exposes remaining results and a way to narrow them. Test duplicate rows at the page boundary and a rejected second page. [List helper](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/load-more.ts) |
| Completion timing | The core mutation factory starts invalidates work in the background. A promise returned from update is awaited before the caller’s success callback. Select the contract by what the next screen needs. Verify it by holding the refresh pending while the write succeeds. [Mutation factory](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/core/src/react/mutations.ts) |
| Cache scope | Automation edits cancel an older detail read, install the returned entity and invalidate affected list families. A changed filter or sort order may move the row. Project edits currently invalidate the entire detail family. Before narrowing, account for the separate or-gone key, selected projects and all affected lists. [Automations](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/automations.queries.ts) · [Projects](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/projects.queries.ts) |
| Optimistic changes | Serialize watch writes per repository and preserve the latest requested value. Awaiting a refresh alone cannot identify the click whose pending state may be cleared. Use the repository-watching acceptance case above. |

**Verification.** The four consumer suites for Automation queries, WhatsApp chats, Projects and project lookup by ID passed 47 tests. The additional sequencing and pagination cases in this table are proposed acceptance criteria.

### React Hook Form and Zod conventions

A scan of 33 production feature files calling useForm found 31 using useZodResolver. The two exceptions are StartSessionForm in Tasks and useNewSessionForm in Sessions. Both construct launch payloads from interdependent choices. The current forms rule calls for shared Zod validation. Compose constraints for the actual draft fields and keep live host availability and pending state in one submission guard. [Forms rule](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/.agents/rules/forms.md) · [Task launch](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/forms/start-session-form.tsx) · [Session draft](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/hooks/use-new-session-form.ts)

| Decision | Standard and check |
| --- | --- |
| Input and output | TaskForm already names separate input and output types and passes validated output to onSubmit. Use that pattern when Zod changes the type. Profile, Bot Profile, Bot Runtime and Bot Home Host parse the same schema again after resolution. Remove that repetition only after checking transformations. Preserve the empty username to null conversion and the bot profile’s changed-fields patch. [Task form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/forms/task-form.tsx) · [Resolver](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/forms/hooks/use-zod-resolver.ts) |
| Editing and refresh | Nine files supply reactive values. Profile has a reproduced reset. Audit Gmail label, the three bot settings forms, task editing, task launch, milestones and calendar events with a dirty field and an unrelated incoming change. Establish whether the caller can actually change values while editing before calling these defects. |
| Submission | Route clicks, keyboard shortcuts and form submit through one readiness guard. Reuse its failure reason for the disabled state and explanatory text. A rejected or pending attempt should preserve the current draft. Test the offline-host shortcut case recorded above. |
| Errors | The kit maps server field paths to translated errors and preserves an alert for unknown paths. Its helper checks field existence. The caller must also establish that a late error still describes the current record and submitted value. Test switching records or correcting a field before rejection. [Server error helper](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/forms/hooks/use-server-field-errors.ts) |
| Reuse | Keep schema composition, input controls, error placement and save-row presentation reusable. Leave changed-field patches, launch decisions and post-save navigation with the workflow that owns them. |

**Verification.** All 23 tests in the browser kit’s four forms suites passed. These cover shared infrastructure. The eight additional reactive-value cases above remain proposed application checks.

### Component composition and props

**Review the decisions a caller has to coordinate.** In production TSX under apps/web/src/features, 18 of 624 top-level PascalCase function declarations with a destructured first parameter took at least ten properties. This scan excludes tests under __tests__ and misses arrow components and whole-object parameters. Use the count to find examples. A lint limit would reward hiding the same properties in a bag.

#### Make invalid combinations impossible

[ModelProviderActions](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/components/model-provider-actions.tsx) takes 15 props, including eight booleans. A caller can pass `canAddKey={true}` without an `onAddKey` handler and render an enabled button that does nothing. The [current caller](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/model-providers.tsx) supplies the handler. This is a risk in the type contract, not an observed broken button.

- Let the section decide eligibility once. Pass an optional `onAddKey` and render the action when present. Keep `unavailableReason` separate because an eligible action may need to stay visible and disabled with an explanation.
- For Make default, pass the pending provider ID and compare it with the row ID. No pending ID means idle. A match shows progress. Any pending ID disables the action across rows. This eliminates the impossible combination of a busy row and an idle list.
- If sign-in and key providers need different required actions, use the existing provider discriminator or separate action components. Keep independent operations such as removal separate. Avoid a new enum for every combination.
- Protect the contract with cases for sign-in, one key, multiple keys, capacity reached, unavailable storage and a default change pending on a different row. Verify visible actions, disabled states and which callback fires.

#### Keep the form boundary useful

[StartSessionForm](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/forms/start-session-form.tsx) takes 23 props. The [draft section](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/sections/start-session-draft.tsx) looks up a host by ID in four callbacks. Start by resolving the selected host once per selection and letting the host controls share that result. Keep the form in charge of field values and validation. Preserve the branch and folder render functions where they let the parent supply query-backed controls using current form values. Check that changing hosts updates availability and account choices together, including when a host disappears.

#### Choose the smallest composition mechanism

| What the consumer needs | Preferred interface |
| --- | --- |
| A value or independent action | Named prop or callback |
| Content known by the parent | Children or a named React node |
| Content that needs a value owned by the child | A render function that receives that value |
| Related children that read one shared state | Compound components such as [QueryState.Pending, Error and Data](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-tools-breakdown.tsx) |
| The same capability across distant descendants whose parents only forward it | A scoped provider such as the [inbox chat slots](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/inbox/hooks/use-inbox-slot.ts) supplied by the [route](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/routes/_authenticated/inbox.tsx) |

Use TypeScript to enforce required callbacks and mutually exclusive variants. Reviewers should be able to point to a contradictory input, a repeated decision or a forwarding path before requesting a split. Keep local state with its owner and avoid adding Context solely to shorten a signature.

### Rendering boundaries and React Compiler

**Keep the current policy.** The [compiler check](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/scripts/check-react-compiler.mjs) reported 2,018 files compiled, zero files with skipped functions and zero diagnostics. All 82 tests in the 11 web feature render suites passed. These checks cover different questions. The first detects skipped optimizations. The tests exercise component behavior with the compiler off. Neither measures browser latency.

#### Where to put a subscription

Start with the event and name the visible elements that must change. Put the subscription at the smallest common owner of those elements. Pass stable identifiers through the list when rows can subscribe independently. Avoid introducing a store just to follow this pattern for a static list.

| Event | Expected behavior | Existing evidence |
| --- | --- | --- |
| The same sessions arrive on a poll | Zero row renders | [Sessions sidebar](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/__tests__/sessions-sidebar-render.spec.tsx) |
| The highlighted session changes | Only the previous and next rows render | Same sidebar suite |
| A user types in sidebar search | Rows stay untouched until the search settles | Same sidebar suite |
| Five transcript entries arrive after ten completed turns | Only the active turn renders for those entries | [Chat render test](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/__tests__/session-chat-render.spec.tsx) and [per-turn subscription](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/session-chat-turn.tsx) |
| A minute passes on the devices screen | Relative ages change without redrawing whole rows | [Devices render test](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/profile/__tests__/devices-render.spec.tsx) |

Keep the existing Biome restriction on manual memoization outside hooks. Inside hooks, identify the consumer that needs stable identity before adding a cache. For example, [useAnalyticsQuery](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/hooks/use-analytics-query.ts) keeps a query object stable across unrelated renders for a deferred read. Moving an expensive expression into a hook solely to get around lint leaves the original update pattern intact.

#### Where render counts can miss work

[SessionChatFind](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/session-chat-find.tsx) searches in the debounce callback to select the last match and again during render to calculate the hit list. A changed, nonempty query can therefore trigger two full scans. [findInChat](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/lib/chat-find.ts) walks every turn and converts Markdown replies to searchable text. The existing per-turn render test does not exercise this search path.

**Measurement proposed before changing code.** Replay a short and a long conversation with search open in a production build. Count scans and Markdown conversions when a query settles, when stepping between matches and when a new reply arrives. Measure input-to-highlight latency separately. If the duplicate work is material, make the settled query and current transcript produce one result list shared by selection and navigation. Verify that a new search starts at the last hit, navigation wraps, and streamed replies update matches. No browser timing was collected in this pass.

### Loading, errors and empty results

**Keep QueryState. Render refresh feedback outside the branch that chooses the list or its empty message.** A cache can contain a valid empty array while the latest request has failed. Whether there are rows and whether the refresh worked are separate facts.

#### Two additional P1 findings in Bot Settings

| Section | Cached input when the accounts refresh fails | Observed result |
| --- | --- | --- |
| [Telegram](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/bot-telegram-gateways.tsx) | The only account answers for another bot | The no-Telegram message appears alone. The early return skips the alert. |
| [WhatsApp](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/bot-whatsapp-gateways.tsx) | A connected account has no confirmed owner number | The no-WhatsApp message appears alone. The early return skips the alert. |

Two temporary component tests supplied these hook results with a refresh error and checked that each empty message appeared without the alert. These reproduce the current behavior, using mocked reads and an alert marker. They do not simulate a network failure in a browser. The same issue occurs in ArtifactGallery for an empty source array. The gateway examples show why testing just an empty array misses filtered results.

The [Telegram](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/telegram.queries.ts) and [WhatsApp](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/whatsapp.queries.ts) hooks combine account, host and bot errors. Keep the message general while the hook returns a combined error. If a section needs to say exactly which data is stale, preserve that distinction in the product hook.

#### One rule for each transition

| Transition | Expected UI |
| --- | --- |
| First request pending | Show a shape-matched placeholder with the existing loading announcement. Keep unrelated controls available. |
| First request fails without cached data | Show an error and retry for that section. A failed picker read must leave its loading state. |
| Successful read with zero records | Explain what belongs here and offer the first action when available. |
| Records exist but none match | Explain the active filter or eligibility condition. Offer Clear filters only for user-controlled filters. |
| Refresh fails with cached rows, zero rows or zero matches | Keep the prior result and expose the refresh error in every branch. Qualify any empty message as the last known result. Clear the alert on recovery. |
| One of several independent reads fails | Keep successful sections usable and identify the failed section. Wait for all required reads to succeed before declaring the whole view empty. |
| Loading the next page fails | Keep existing rows. Offer retry at the pagination control. |

[ScheduledMail](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/mail/sections/scheduled-mail.tsx) already guards its early return with the absence of an error and checks for further pages. Follow that example when an empty section is normally hidden. For a visible section, render the alert once above the result branch. Keep these decisions local to the section because only it knows why its list is empty.

#### What to enforce

The [structure check](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/scripts/check-frontend-structure.mjs) passed across two apps and 42 packages, and all seven [QueryState tests](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/layout/components/query-state.spec.tsx) passed. The check verifies slots and looks for an alert or documented exception in a Suspense reader file. It cannot tell whether an early return bypasses the alert or whether that alert receives the right error.

Keep the structural checks and add behavior tests at the sections with conditional returns. Start with Artifacts and the two gateways. For each, seed an empty or ineligible result, fail the next read, assert visible refresh feedback, then succeed and assert the warning clears. Repeat with a visible row and verify it survives. Test first-load retry at the shared boundary. Avoid another general state wrapper or a blanket ban on early returns.

### Dialogs, drawers and overlays

**P1 · A completed Gmail rename can discard the next draft.** In Settings → Mail, start renaming an account and submit. While Save is pending, use the header close button, reopen Rename on the same row and type another label. When the first request succeeds, the new editor disappears with its unsaved text.

A temporary component test reproduced this sequence with the real row, dialog, form, mutation hook and query client. A deferred mail repository response controlled the timing. The test verified that the first input was disabled, that the new input contained the second draft and that it disappeared after resolution. This was a component test, without a live Gmail account or browser session.

The [form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/mail/forms/gmail-label-form.tsx) disables Cancel while saving. The [dialog](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/mail/dialogs/rename-gmail-account.tsx) still accepts dismissal and registers the same close callback for success. The [parent row](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/mail/sections/gmail-account-row.tsx) clears whichever dialog is open when the callback runs. Checking the account ID alone cannot distinguish two edits of the same account.

**Recommendation for Rename.** Follow [ProjectEditor](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/dialogs/project-editor.tsx). While a short save is pending, hide the header close button, reject dismissal requests, disable Cancel and prevent duplicate submission. On failure keep the draft, display the error and restore dismissal. On success close once. If a workflow must support dismissal during a long operation, let the write update cached data but allow it to close only the opening that initiated it.

#### Ownership and placement

| Situation | Owner and behavior |
| --- | --- |
| One row opens Rename or Disconnect | The row owns a single active choice. Mount only the active dialog. Each dialog owns its write and failure. |
| Several distant screens open the same editor | Use the existing [ConsoleDialogs](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/providers/console-dialogs.tsx) provider for shared entry points. Keep the editor and draft in the owning module. |
| A destructive action needs confirmation | Use [ConfirmDialog](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/layout/dialogs/confirm-dialog.tsx). For a batch, use [BulkConfirmDialog](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/layout/dialogs/bulk-confirm-dialog.tsx) when retrying failed items matches the operation. |
| A menu or popover opens a dialog | Put the editor under an owner that survives menu dismissal. On close, restore focus to the trigger or a surviving neighbor if the item was removed. |
| The target changes while editing | Treat a different record as a new draft. Preserve dirty fields across a refresh of the same record. Scope late completion callbacks to the initiating opening. |

The inventory found 49 TSX files under feature dialogs directories and 23 production feature TSX files using ConfirmDialog. These are file counts. There were no direct Drawer or Sheet JSX tags in web app source. Keep a drawer as a presentation option when a real workflow needs it. Defer a separate directory and global overlay manager.

#### Verification for the proposed change

Exercise Cancel, Escape, outside click and the header close button while pending. Verify failure preserves typing and permits retry. For dismissible workflows resolve an older write after reopening the same record, switching records and opening a different action. In each case assert the current dialog, draft and focus survive. Use a browser for keyboard and focus checks.

Five existing confirmation tests and three project and milestone dialog tests passed. The temporary Rename reproduction was removed after the review. Add the regression test with the eventual fix. A lint rule matching a disabled Cancel button alone would have passed the broken form.

### Tables, pagination and selection

**P2 · Two pagers show impossible ranges after the list shrinks.** A bookmarked page can outlive its rows. The earlier pages remain accessible, so this is recoverable. Two temporary component tests captured the values passed to the translation function.

| Trigger | Observed | Recommended result |
| --- | --- | --- |
| Open Runs page 3 at 10 per page with 17 runs remaining | [RunsTable](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/sections/runs-table.tsx) renders no rows and requests “21–17 of 17”. | Offer page 2 and show “11–17 of 17” only after those rows arrive. |
| Remove the only item on Automations page 2 at 25 per page | [ListPageFoot](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/components/list-page-foot.tsx) keeps Previous but requests “0–25 of 25”. [Bot routines](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/sections/bot-routines-table.tsx) shares this footer. | Return to page 1 or show an explicit empty page with a way back. Never label an empty page as displaying records. |

The [runs repository](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/database/automation-run.repository.ts) orders by creation time and ID and applies the requested offset. The [controller](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/queries/find-automation-runs/find-automation-runs.http.controller.ts) echoes the requested page. The [automation list](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/automations/database/automation.repository.ts) also uses an offset. By contrast, [WhatsApp](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/whatsapp/database/whatsapp-chat-route.repository.ts) clamps the requested page and [tool analytics](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/api/src/analytics/queries/find-tool-analytics-breakdown/find-tool-analytics-breakdown.http.controller.ts) promises the last page. Verify the endpoint contract before treating an empty array as proof of a defect.

**Uniform behavior for numbered lists.** Let the route own shareable filters, sort and page. Reset page when the result set changes, as [Runs filters](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/hooks/use-runs-filters.ts) does. Let the server order the full result with a stable tie breaker. Page counts and facets describe the matching set. A client sort of only the visible page cannot supply a global order.

- Use the returned page and limit. With rows, compute the first position from the offset and the last from the actual row count. With zero total, show the appropriate empty state.
- With a positive total and an offset beyond the end, recover to the last valid page. Replace the stale URL only if the answer still belongs to the active filter and page. A late deferred answer must never undo a newer filter. Suppress the numeric range during recovery. If the returned page is already in bounds but empty, preserve navigation and allow retry without a redirect loop.
- Put the arithmetic and bounds tests beside the browser kit’s [listPageOf](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/stats/lib/list-page.ts). Keep the route transition with its owner. The existing [ListPager](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/stats/components/list-pager.tsx) hides navigation for fewer than two pages, so simply switching to it cannot recover an out-of-range request. Test the final deletion, a manually entered high page, a partial last page, a zero total and a filter change before the old result arrives.

**Growing lists.** Use [loadMoreOf](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/load-more.ts) for accumulated pages. It keeps the first copy of each key and separates refresh from next-page failure. Deduplication handles overlapping pages. It cannot recover an omitted row when another writer deletes a preceding record between offset requests. Where continuity matters, prefer an existing cursor contract. Verify a repeated boundary row, a failed continuation, retry and a filter change while loading. Keep a capped preview visibly distinct from a list promising all results.

**Selection differs across lists.** A temporary hook test selected task A, changed the order to show only B, selected B and restored both rows. [useCardSelection](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/hooks/use-card-selection.ts) returned A and B. While hidden, A was excluded from the visible selection. The [shared hook](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/layout/hooks/use-multi-selection.ts) drops keys permanently when they leave the list. This is a policy difference. The test did not perform a write or navigate a real route.

Recommend visible-only selection by default. Clear a hidden anchor along with its selection. If selection must span pages, expose the total selected and the number outside the view before confirmation. Freeze the submitted IDs, reconcile only those IDs and keep failed ones available for retry. Retain board-specific range and marquee behavior. Test filter → select → clear filter, Shift after an anchor disappears, Escape under a dialog, and a delayed bulk success after a new selection.

**Virtualization.** Keep server paging and rendering cost separate. [Session chat](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/session-chat.tsx) already limits mounted history and extends the window for search. Before adding a virtualizer, measure mounted rows, input latency and scroll position on a long realistic list. Compare variable-height rows, keyboard focus, browser search, screen-reader position, and restoration after navigating back. No performance trace justifies a new dependency in this review.

### Keyboard ownership and translation checks

**P1 · New Task fires inside a delete confirmation.** [BoardScreen](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/screens/board.tsx) keeps the New Task shortcut active while [BoardColumns](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/sections/board-columns.tsx) opens [bulk deletion](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/dialogs/delete-tasks.tsx). The [shortcut](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/hooks/use-new-task-shortcut.ts) excludes a dialog ancestor. The shared [confirmation](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/web/src/layout/dialogs/confirm-dialog.tsx) uses the separate alertdialog role.

A temporary test mounted the real shortcut and confirmation, focused Cancel and pressed bare N. The callback fired once. The existing [shortcut test](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/__tests__/new-task-shortcut.spec.tsx) covers the ordinary dialog role. The probe stopped at the callback and did not delete a task or exercise router navigation.

**Acceptance.** A foreground modal owns keyboard input. Test both dialog roles, a focused button, a text input, composition, held keys, modified keys, a previously handled event and a bare N after dismissal. Confirm that the board URL stays unchanged while a modal is open. Retain local rules for nested widgets. [Inbox](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/inbox/hooks/use-inbox-keys.ts) yields arrows to groups and menus, and [bot stop](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/hooks/use-escape-to-stop.ts) checks popups and composition. Share a small browser predicate if those callers need the same check. Keep the product actions local.

**Copy and locale.** A static comparison across [declared namespaces](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/translations/namespaces.json) found 5,153 English and 5,316 Spanish leaf keys. Every English key exists in Spanish. The 163 extra Spanish keys are plural forms ending in `_many` with a corresponding English `_other`. Double-brace interpolation tokens matched on all common keys. This verifies consistency of placeholders. It cannot establish translation quality, live namespace loading or layout. Include both locales when checking the corrected ranges, plural bulk counts, long labels and accessible names.

### A portable frontend architecture

Use the same ownership and import rules for a console, wallet or habit tracker. The product supplies the module names. A module can begin as a single screen. Introduce a directory when that screen acquires private collaborators, or when several independently used views form a family. The paths in this proposal illustrate the target layout. The current console enforces a flat set of kind directories under `features/<module>/`. [Current placement rules](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/.agents/rules/frontend-architecture.md)

| Boundary | Owns | Dependency rule |
| --- | --- | --- |
| App shell and routes | Providers, navigation, URL parameters, screen composition | Mount a module's screen entry. Pass route-specific input to the workflow. |
| Product UI modules | Screens, workflows, drafts, selection, submission feedback and private UI | Consume product operations and UI kits. A sibling module may use an explicitly exposed entry when the dependency is acyclic. Use a named entry file so exposing one component does not expose its directory. |
| Product logic and data access | Entities, business rules, queries, operations and wire mapping | Expose operations callable by another screen or platform. Keep routes, DOM components and browser-specific behavior out of this boundary. In Oppenheimer the kernel belongs in frontend/core and console-specific domain logic in frontend/consumer. |
| Design system and platform kit | Accessible controls, rendering primitives and reusable browser behavior | A select accepts options and emits a selection. The browser kit can compose it with browser behavior. Product-specific eligibility, routing and mutations belong to the caller or its domain operation. |

**Worked examples**

| Product and user action | Proposed UI owner | Private pieces and domain boundary |
| --- | --- | --- |
| Console · inspect automation runs | `automations/tables/runs/` | The table owns the run row, status filter and paging controls. The runs query owns fetching and cache identity. An embedded view can mount the table through its entry. |
| Wallet · send a transfer | `transfers/send/` | Keep recipient, amount and review steps together because they edit one draft. Send supplies eligible accounts to an account picker and calls the transfer operation on confirmation. The operation enforces eligibility regardless of caller. |
| Habit tracker · record a check-in | `habits/check-in/` | Keep habit choice, completion feedback and undo together. Date eligibility and duplicate check-in rules belong to the product operation so Today and the calendar agree. Either screen can launch the same workflow. |

**Decide what to share by testing the caller contract.** Send and Receive can use an accounts-owned picker if both supply options, a selected account ID and a change handler. A reminder editor and check-in can share a habit picker on the same terms. Each caller still determines what the choice means. In the actual console, Analytics includes an “All projects” filter while Move Session excludes the current project as a destination. Sharing project lookup preserves both behaviors. Merging their selection rules would lose that distinction. The public Peersyst wallet illustrates this split with a signer-owned wrapper that supplies the wallet selector's value and change handler. [Analytics picker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/analytics-project-picker.tsx) · [Move Session picker](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/move-project-picker.tsx) · [Peersyst signer example](https://github.com/Peersyst/near-mobile-wallet/blob/35e4ec50f45707a439a357ff393f3ecde3ac36d5/src/module/signer/containers/SignerWalletSelector/SignerWalletSelector.tsx)

**Acceptance criteria for future lint rules.** A route importing the runs screen and an embedded view importing the runs table entry should pass. A sibling workflow importing a private run row should fail, even through a path alias. A design-system select importing a wallet query should fail. A domain operation importing a check-in screen should fail. Keep business vocabulary and workflow names in the product. Enforce dependency direction, privacy and cycles mechanically. The console pilot below exercises these rules before changing the scaffold.

### Directories, promotion and dependencies

**Re-evaluated target, 21 December.** Earlier drafts grouped files first by technical kind, then proposed standard directories for recurring shapes such as menus and skeletons. Tracing the imports changes the recommendation. Group the files that implement one user interaction together. A directory such as tables or dialogs is useful when it names a family of independently identifiable views. A row, menu, loading placeholder or field private to one view stays with that view. Proposed paths below use direct business modules under apps/web/src. The current repository convention still uses features. [Current directory contract](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/ARCHITECTURE.md)

The Automations module gives a concrete test. AutomationsTable renders AutomationTableRow, which owns AutomationRowMenu. BotRoutinesTable renders a different row. Both tables use ListFilterBar. RunsTable renders RunsFacets and is also mounted in the automation detail. Multiple screens use RunsSkeleton to stand in for the same runs view. These relationships determine placement more reliably than filename suffixes. [Automations table](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/sections/automations-table.tsx) · [Automation row](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/components/automation-table-row.tsx) · [Routines table](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/sections/bot-routines-table.tsx) · [Runs table](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/sections/runs-table.tsx)

```text
apps/web/src/
  routes/
  automations/
    screens/
    tables/
      automations/
        automations-table.tsx
        automation-table-row.tsx
        automation-row-menu.tsx
      routines/
        bot-routines-table.tsx
        bot-routine-table-row.tsx
      runs/
        runs-table.tsx
        runs-facets.tsx
        runs-skeleton.tsx
      list-filter-bar.tsx
      table-skeleton.tsx
  projects/
    dialogs/
      project-editor/
        project-editor.tsx
        project-name-field.tsx
        project-host-field.tsx
        project-repositories-field.tsx
  bots/
    composer/
      bot-composer.tsx
      bot-slash-menu.tsx
      bot-mention-menu.tsx
      bot-composer-image.tsx
    transcript/
      bot-transcript.tsx
      bot-transcript-skeleton.tsx
      events/
        approval-event-line.tsx
        session-event-line.tsx
  profile/
    forms/profile-form.tsx
```

**Placement procedure for a new file**

1. Identify the business module and the named view or operation that gives the file its meaning. Routes mount screen entry points. A hook that reads product data, a pure field and a table implementation may have distinct dependency permissions while belonging to one visual unit.
2. Keep a standalone form, table or dialog as one file. When the view has private collaborators, put its entry file and collaborators in one directory. A module with several independent tables or dialogs can group those units in tables/ or dialogs/. Avoid creating empty folders from a template.
3. For several callers, trace what they are displaying. The full chat and side chat both load the same transcript, so both can import the transcript's placeholder. When two different tables use the same filter bar, place the bar at their common tables boundary. Cross-module or cross-platform promotion requires a stable reusable contract.
4. Subdivide a large unit when a real family of implementations shares a contract. Bots has fourteen event-line files, supporting a transcript/events directory. A single composer image can remain next to its composer. A table's menu stays beside the row that opens it. A menu that opens a separately reusable confirmation delegates completion to its dialog.
5. Apply the same ownership rule to fixtures and tests. Put tests for the table or composer within reach of its entry point. Keep full route, replay or integration tests at the boundary whose behavior they verify.

**Import contract.** Consumers outside the unit import its entry or an explicitly supported companion, such as a skeleton required by the parent Suspense boundary. Treat private rows and fields as internal. Keep shared component primitives in design-system/web, browser behavior in frontend/web, and business queries in their product owner. Colocation leaves the existing restrictions on what a presentational leaf may fetch intact. ProjectRepositoriesField currently orchestrates an options read and an installation action. In a move-only change, preserve its behavior and classify it as a connected collaborator. A future split could put loading in a hook and pass options into a presentation component. [Project editor](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/dialogs/project-editor.tsx) · [Repositories field](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/sections/project-repositories-field.tsx)

**Pilot and enforcement.** Start with the three Automations tables. Record current imports and public entry points. Teach the checker one valid nested table with a row and one invalid import from an unrelated module into its private row. Preserve thin routes, typed form schemas, component dependency rules and test discovery. Move imports without changing query keys, selection or mutations. Verify that row actions, filters, pending layouts and embedded runs still work in each caller. Then try the project editor and the Bots composer. Amend the scaffold only after the rule works for all three examples.

### Placement pilot · tables and a composer

Current layout, selected production files. Paths are relative to apps/web/src/features.

```text
automations/
  sections/     automations-table, bot-routines-table, runs-table, runs-facets
  components/   automation-table-row, automation-row-menu, bot-routine-table-row,
                list-filter-bar, list-page-foot, filter-row, runs-period, runs-skeleton
bots/
  sections/     bot-chat-body, bot-composer
  components/   bot-composer-image, bot-slash-menu
  hooks/        use-bot-images, use-bot-draft
  lib/          bot-drafts
  dialogs/      edit-bot-routine
```

Proposed layout, selected files under apps/web/src. The named entries in parentheses describe what their callers can use.

```text
automations/tables/
  automations/  automations-table (entry), automation-table-row, automation-row-menu
  routines/     bot-routines-table (entry), bot-routine-table-row
  runs/         runs-table (entry), runs-skeleton (companion), runs-facets, runs-period
  filter-row, list-filter-bar, list-page-foot, table-skeleton
bots/composer/
  bot-composer (entry), bot-composer-image, bot-slash-menu, use-bot-images
  bot-drafts (exposes fillBotDraft to the routine editor), use-bot-draft
```

AutomationsOverview mounts AutomationsTable. Its table owns the pending delete target so confirmation survives the row menu closing. RoutinesOverview mounts BotRoutinesTable. Its row opens the owning bot’s routines. Those rows have distinct actions and belong to their respective tables.

The two overviews use TableSkeleton. Their tables share ListFilterBar and ListPageFoot. Both map server facets into choices and synchronize filters with the URL. Each caller supplies its owner dimension (project or bot). RunsOverview and AutomationDetail mount RunsTable, which uses the lower-level FilterRow, a time period and its own pager. Embedding it for one automation suppresses the workspace facets. RunRow already comes from the design system. The proposed tree therefore needs no local run-row file.

BotChatBody mounts BotComposer. The composer coordinates attachments with the send attempt so a failure can restore the corresponding images and text. Keep that behavior and its tests at the composer boundary. EditBotRoutine also calls fillBotDraft. Expose that one operation to the dialog and keep the draft store, image handling and send recovery private.

One proposed import rule covers both examples. Resolve aliases, identify the owning unit, and allow imports from outside it only through a declared file and export. AutomationDetail → RunsTable, a loading boundary → RunsSkeleton, and EditBotRoutine → fillBotDraft pass. RoutinesOverview → AutomationTableRow and EditBotRoutine → the draft store fail. These are proposed checker fixtures. This pilot traced source imports and ownership without running behavior tests.

### Placement pilot · project editor

One public dialog serves several openers. ConsoleDialogs mounts ProjectDialog, closes it on success and forwards the saved project to the opener. This lets a session composer select the result and another caller navigate. ProjectDialog selects create or edit mode, presents pending, failed and missing reads, and keys the editor by project ID. The public entry should remain ProjectDialog.

The mounted ProjectEditorDialog owns one form store and the create-or-update decision. It initializes the draft, maps field errors, prevents ordinary dismissal during a save and reports success. Keep the form schema and draft-to-input conversion beside this workflow. The separate delete confirmation owns its mutation. Cancelling it returns to the still-mounted draft. Multiple openers already reuse this entire workflow, so they supply no evidence for a standalone ProjectForm.

Subscribe at the smallest owner. ProjectNameField binds the name. ProjectRepositoriesField binds repository rows, searches options, preserves existing row settings, handles retry and launches repository access management. Its reusable visual control is RepositoryAddField in the design system. The connected field belongs inside the editor. Moving those reads up to the dialog would broaden subscriptions. The existing render test protects a name keystroke from rerendering pickers.

Keep server operations in frontend/consumer. Creating a project invalidates list queries. Updating one invalidates list and detail queries. The editor supplies validated input and reacts to the result. A second host that needs the same editable fields but different submission or navigation would justify extracting form content.

Proposed placement under projects/dialogs/project-editor/ groups the public project dialog, private editor, loading shell, fields and draft helpers. The console dialog provider imports the public entry. An external import of the repositories field fails the proposed privacy rule. Acceptance cases include a failed read with Retry, a missing project, edit A followed by edit B, a failed save that retains input, cancelling deletion with a dirty draft, and reading repository options without rerendering unrelated fields.

[Dialog entry](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/dialogs/project.tsx) · [Editor](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/dialogs/project-editor.tsx) · [Repository field](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/sections/project-repositories-field.tsx) · [Product mutations](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/packages/frontend/consumer/src/react/projects.queries.ts) · [Render test](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/__tests__/project-dialog-render.spec.tsx)

### Placement pilot · calendar views and navigation

The route owns the selected view and date. CalendarScreen composes the header, filters, active grid and dialogs. Day and Week use AgendaGrid, while Month uses MonthGrid. Both grids compose CalendarSurface, which opens items, reports failed or partial reads and dispatches event or task moves. Each grid supplies its own drop policy because a month cell identifies a date while an agenda slot can also identify a time.

The day/week rail has two independent date ranges. Mini Month owns the month being browsed until the user picks a day. Up Next reads forward from today even when the main grid displays another week. All three can use the same calendar-item query hook with different ranges. Hoisting its result into CalendarScreen and passing one array to every panel would give the rail incorrect data.

Proposed placement groups the month grid, agenda grid and shared surface under calendar/views/. Keep Mini Month and Up Next under calendar/rail/. Keep the route-aware view hook and the range-aware item hook accessible inside Calendar because the grid, rail and header have different consumers. CalendarSidebar is mounted by the console shell and needs its own supported entry. A rail component used by CalendarScreen stays private.

Acceptance cases for adoption: page through Mini Month and verify the main grid stays on the selected date, then pick a day and verify the route changes. Navigate to a historical week and verify Up Next still reads from today. Drop an event on a timed agenda slot and on a month cell and verify the view-specific move policy. A shell import of CalendarSidebar should pass and a shell import of the private mini-month implementation should fail.

[Screen](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/screens/calendar.tsx) · [Shared grid behavior](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/sections/calendar-surface.tsx) · [Mini Month](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/sections/calendar-mini-month.tsx) · [Up Next](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/sections/calendar-up-next.tsx) · [Shell caller](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/routes/_authenticated/-console-sidebar.tsx)

### Placement pilots · Tasks, Inbox and Sessions

**Tasks · ownership of a cross-module action.** TaskSessionsRow opens LinkSessionPicker. The picker reads sessions, hosts and the project, excludes sessions already linked and submits the task ID, session ID and observed task status. Place it under tasks/session-links/ with the row. The business operation determines ownership even when the options come from another module. A concrete failure case also belongs here. The picker reads only data from the sessions query and treats undefined as loading. If the first read fails without cached data, the source renders the skeleton and offers no retry for that read. The visible error alert handles the link mutation. Test a rejected first read separately from a rejected link write. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/sections/link-session-picker.tsx)

**Inbox · composing complete workflows.** The inbox route supplies BotSideChat and SideSession through two render callbacks. InboxScreen passes these to its descendants. Keep selection, next/previous navigation and the decision to show an embedded reply in inbox/reader/. The embedded chats retain their own lifecycle. The route is the composition point for these independently owned workflows. An import fixture should allow the route to compose the published UI entries and reject an inbox card reaching into either chat implementation. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/routes/_authenticated/inbox.tsx)

**Sessions · ownership of a live resource.** SessionTerminal keeps the terminal grid mounted while showing a chat overlay. The terminal hook owns stream setup, event listeners and teardown. Put this session-specific wiring under sessions/terminal/ and keep the generic terminal frame in the design system. The unit remains alive for the lifetime of the session pane. Acceptance cases should switch from Terminal to Chat and back without a new stream or resize caused by hiding the grid, then unmount the pane and verify that listeners and the stream are released. [Source](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/session-terminal.tsx)

### Component shapes observed across the console

The previous tree illustrated the composer pilot. A broader inventory at the same revision found 814 production TSX files across 21 app modules, including 319 in components and 337 in sections. The two TSX hooks are included in 814. Shared platform and design-system package internals are outside this count. Counts below use exact filename endings in components and sections. They give a reproducible lower bound for each shape. For example, device-picker is counted under picker while repository-branch-select implements a related interaction under another name.

| Shape | Examples in the app | Proposed placement |
| --- | --- | --- |
| Commands and choices | BotSlashMenu, DevicePicker, RepositoryBranchSelect, LinkSessionPicker | Use menus for commands and pickers for values or targets. Keep each with the view that owns it. A picker that loads options or commits a change keeps that orchestration at its feature boundary. |
| Inputs and field groups | GroupNameInput, ProjectNameField, ProjectRepositoriesField, InboxQuestionField | Keep fields under the form or editor that owns them. Supply options to a presentational field through props. Keep options lookup and failure recovery with the connected editor. |
| Collections and items | RunsTable, AutomationTableRow, InboxList, InboxRow, ArtifactGallery, BoardColumns, MonthGrid | Keep a row with its table, a card with its board, and paging, filtering or selection with the collection that owns it. A feature with several related tables can use tables/. |
| Search, filter and bulk actions | CalendarFilters, RunsFacets, InboxFilterChips, InboxSelectionBar, WhatsappChatsBulk | Group these with the collection whose visible set and selected IDs they change. Reuse keyboard and selection primitives through the browser kit. |
| Navigation and layout | SessionTabs, ConsoleRail, PlanSidebar, CalendarHeader, PublicSiteLayout | Place persistent structure with its owning screen or shell. Promote a product-independent layout only when two callers share its navigation and focus contract. |
| Decisions and editors | BotApprovalCard, InboxQuestionAnswer, AutomationEditor, EditorWhereStep, BotDocumentEditor | Group by the business workflow. BotApprovalCard reads the pending approval and submits a decision. Its card appearance alone says little about its dependencies. |
| Indicators and feedback | TelegramStatus, ChatHealth, NextRunCountdown, SessionRetryStart, TerminalFailure | Keep status, pending, recovery and local clock displays beside what they describe. Skeletons have the special contract of tracking the loaded layout. |
| Data visualizations and summaries | AiLimitWindow, AnalyticsTile, WorkCharts, MilestonesTimeline, ProjectUsagePanels | Put chart projections and metric presentation with the report. Chart drawing, axes and generic accessibility belong to reusable chart primitives. |
| Feeds and chat | BotTranscript, ApprovalEventLine, ChatTurn, SessionChatComposer, BotActivityFeed | Group by transcript, composer or activity. Within a transcript, turns, event renderers and attachments can warrant distinct folders with representative fixtures. |
| Browser and media surfaces | SessionTerminal, PreviewFrame, DeviceFrame, ChatImages, WhatsappQrCode | Place browser lifecycle and resource cleanup with terminal, preview, desktop or attachment capabilities. A visual frame and a live connection have different responsibilities. |
| Page entry, modal interaction, validated form and loading placeholder | BotChatRoute, delete-bot.tsx, ProfileForm, AiPageSkeleton | Screens, dialogs, forms and skeletons remain recognizable roles. Small singleton views can stay directly beside their owner. |

Exact suffix evidence across the 656 files: 80 skeletons in 18 modules, 39 rows in 10, 26 cards in eight, 24 menus in seven, ten pickers in four, ten fields in five, seven tables in two and seven sidebars in seven. Fourteen event-line files occur in Bots alone. A sidebar in each of seven modules suggests local ownership. Fourteen sibling event renderers in a single transcript make a strong case for a local events directory.

**Two checks before assigning a folder.** First identify the owner of the state or business operation. Then identify the interaction a user can recognize. For example, RepositoryBranchSelect takes options and callbacks, while LinkSessionPicker loads projects, sessions and hosts and performs the link mutation. They can share picker primitives. The second keeps the task operation in Tasks. The current rule forbidding product mutations in a purely presentational component still applies to that leaf. Folder labels such as picker or card cannot establish purity on their own.

**Promotion test.** Ask what changes when a second caller adopts the abstraction. If only children, icon, label and interaction callbacks change, it may fit the design system. If it needs a browser API or the shared query-state mechanism, it fits frontend/web. If it expresses an Oppenheimer rule shared across screens or platforms, it fits frontend/consumer or the relevant kernel owner. If it chooses an app route or one Analytics page's chart tones, keep it in apps/web. Keep wire request schemas in shared and generated endpoints in api-client under the current repository rules. A new component such as a tool-call card needs demonstrated reuse, keyboard and focus behavior, loading and error examples, and a showcase fixture.

**State ownership.** Local component state is appropriate for ephemeral interaction. Remote query results have their own cache and lifecycle. A draft belongs to the form or composing feature. A persisted selection belongs to a named owner with a stable item ID. An optimistic change must identify which request can settle it. A single UI area can combine all four kinds, as the watch picker does. Document their reconciliation where the mutation lives. A context provider is appropriate when several descendants actually share a lifecycle. Narrow subscriptions for row-level, typing and clock changes. The compiler cannot correct lost intent or an inconsistent cache contract.

## 3. Feature-by-feature review

Each entry records a concrete owner and a regression to protect. “Preserve” and “measure” are deliberate outcomes. The acceptance cases here describe future checks unless an observation is explicitly marked as reproduced above.

| Feature | Observation and proposed work | Acceptance example |
| --- | --- | --- |
| Analytics | Preserve the independently retryable tools table. Simplify the pace presentation, extract limit-series preparation and match the Models skeleton. Keep selected date range and project in the identity of the reads that use them. [AI page state](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/analytics/sections/ai-page-state.tsx) | Change project after an initial failure. Retry the new request. An adjacent successful section stays visible. A measured zero plots at zero and a missing reading stays a gap. |
| Artifacts | Treat list freshness as a separate concern from first use and filtered emptiness. Keep bulk deletion bound to the exact selected records captured for confirmation. [Gallery](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/artifacts/sections/artifact-gallery.tsx) | Refresh fails after an empty result. Then load artifacts, select two, filter one out and open Delete. Verify the count, identities and final action. |
| Auth | Consent reads the deployment's permission descriptions independently of the URL's requested scope list. Preserve the explicit pending action and failure recovery. The global connection-error page behaved correctly at phone and desktop widths in the offline check. [Consent screen](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/auth/screens/oauth-consent.tsx) | Delay the descriptions and then fail the request. A person can distinguish loading from genuinely unknown descriptions. Restore the connection and verify clear feedback for the action already taken. |
| Automations | Keep draft conversion and schedule rules together. Correct the one-time calendar-date calculation. Preserve the reason for stripping fields irrelevant to a frequency. The editor intentionally handles GitHub and schedule triggers for its own workflow. [Automation draft](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/automations/lib/automation-draft.ts) | Switch weekly → monthly → one-time → weekly, including across both time changes. Check for stale day-specific fields in the payload. Keep explicit wall-clock time and timezone. |
| Bots | Separate transcript, composer, activity and settings as directory capabilities. Keep chat-specific data reads in the product package and focus behavior beside the interactive owner. Fix premature emptiness before moving Activity. [Chat section](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/sections/bot-chat.tsx) · [Transcript replay](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/bots/__tests__/bot-transcript-replay.spec.tsx) | Replay a settled turn, a streaming turn and a queued turn. Toggle Activity and return focus. Typing in the composer preserves transcript order and stays within the existing render test's budget. |
| Calendar | Separate occurrence identity from the automation that a row opens. Keep projection to agenda data pure. Document whether simultaneous triggers represent one run or two entries. [Calendar items](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/calendar/lib/calendar-items.ts) | Use two triggers that coincide once and diverge later. Switch day → week → month. Check count, unique IDs, displayed local date and click target. |
| Cloud Agents | Provider configuration and a pending disconnect are tied to the provider row. Keep that identity explicit if more providers appear. Preserve the last confirmed state while a connection action settles. [Provider settings](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/cloud-agents/sections/cloud-agent-providers.tsx) | Start disconnect on one provider, move focus to another and return a failure. Only the original row shows its pending or failed state. |
| Hosts | Preferences translate stored values and units into labels. Extract that presentation as a pure formatter if another settings view needs it. Keep host-specific preferences and mutation semantics in Hosts. [Host preferences](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/hosts/sections/host-preferences.tsx) | Check inherited defaults, explicit values, duration units and an unfamiliar stored value. Refresh one host while another preference dialog is active. |
| Inbox | The list combines a minute clock, grouping, keyboard selection, marks and responsive presentation. Preserve stable item keys. Profile minute ticks and bulk selection separately before changing component boundaries. [Inbox list](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/inbox/sections/inbox-list.tsx) | Select two items, let the clock advance, then insert a newer item into the list. The chosen IDs and the target of the bulk action stay the same. Measure affected row renders. |
| Installations | The callback hook deduplicates exchanges using the callback state and owns a legitimate external synchronization effect. Preserve the distinction between an installation awaiting approval, an exchange in flight and a failed exchange. [Callback hook](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/installations/hooks/use-connect-installation-callback.ts) | Rerender with a new callback function during an outstanding exchange. Confirm one request. Display a recoverable failure and a clear next action if it fails. |
| Mail | The account list combines capability availability, account limit and mutation state. Share the presentation of settings rows across providers where props suffice. Keep Gmail-specific limits and account state under Mail. [Account settings](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/mail/sections/gmail-accounts.tsx) | Exercise unavailable deployment, empty account list, full list and failed connection. Each disabled action explains the applicable reason. |
| Organizations | Onboarding Ready coordinates workspace, GitHub and host reads. The syntax-tree scan found a six-level conditional chain in this screen. Model each step's state once and render it through a small exhaustive function. [Onboarding Ready](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/organizations/screens/onboarding-ready.tsx) | Hold one source pending and fail a different source. Completed steps stay complete. The corresponding action and explanation belong to the correct step. |
| Profile | Protect dirty fields on same-record refresh. Keep username normalization, the translated resolver and errors attached to their corresponding fields. Revisit the second parse in the submit handler after verifying the resolver's input/output typing. [Profile form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/profile/forms/profile-form.tsx) | Change a field while the profile refreshes. Then test server rejection, meaningful blank username, successful normalized save and explicit Discard. |
| Projects | The editor coordinates creation, editing and delete confirmation with distinct callbacks. Keep the dialog as the mutation owner and check behavior when a response arrives after dismissal. Separate form content if a second host genuinely needs it. [Project editor](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/projects/dialogs/project-editor.tsx) | Open project A, start an edit, and change selection while it settles. Only A is updated. Save on Enter and dismissal during a pending mutation preserve the intended behavior. |
| Public | About, privacy, terms, root error and missing-page screens have small and distinct purposes. Keep these route components simple and use a shared document layout only when navigation and semantics match. [About](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/public/screens/about.tsx) · [Missing page](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/public/screens/not-found.tsx) | Direct navigation and browser Back work at a narrow width. The main heading and recovery action remain reachable by keyboard. |
| Pull Requests | Serialize repository-watch intent per repository. Keep the picker open for multiple selections and maintain the distinction between empty search, failed search and more available matches. [Repository search](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/pull-requests/sections/watch-repository-search.tsx) | A late response from the first of two toggles cannot revert the second selection. Rapidly toggle two different repositories and confirm independent progress. |
| Release | The app version and server version come from independent sources. The current version rows are small enough to read as-is. Keep their labels and provenance clear. [Version rows](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/release/sections/version-rows.tsx) | Simulate a rolling deployment with different console and API versions. Show both accurately and retry a failed server read. |
| Sessions | Preserve the existing separation of terminal runtime, session choices and page sections. Fix the cloud continuation host lookup. Keep expensive terminal updates away from the session list and ordinary form controls. [Cloud continuation](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/sections/session-cloud-continue.tsx) · [Terminal runtime](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/sessions/lib/terminal-runtime.ts) | A reconnect, an offline selected host and a slow create each have distinguishable states. Switching tabs preserves the intended session identity and does not start another worktree. |
| Tasks | The board already distinguishes failures on the board, mutations and loading additional column rows. Preserve per-column progress and the drag snapshot when simplifying the larger section. [Board columns](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/tasks/sections/board-columns.tsx) | While loading one column's next page, fail a move in another. Keep the target column identifiable, restore the moved card correctly and preserve other successful rows. |
| Telegram | The connection form uses a shared input type, React Hook Form and a translated resolver. Keep it as a reference for a provider-specific form that accepts pending state and a submit callback. [Connection form](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/telegram/forms/connect-telegram-form.tsx) | A server field error stays attached to the submitted value. Editing that value clears obsolete feedback. A rejected request leaves the user's input available. |
| WhatsApp | The chats view combines a deferred query, filters, pagination, a per-page checkbox and selected IDs. Make selection lifetime explicit when a filter, account or page changes. Keep WhatsApp's answering policy outside a generic selection component. [Chats](https://github.com/JordiParraCrespo/oppenheimer/blob/04cacce0732ab90f091681d6e2d97af0de90b712/apps/web/src/features/whatsapp/sections/whatsapp-chats.tsx) | Change the filter while older results are still visible. Assert the exact IDs passed to a bulk action. Test an owner row, selected rows across pages and switching accounts. |

## 4. Shared contracts and acceptance tests

### Reads and composition

| Situation | What the user should see | Owner and test |
| --- | --- | --- |
| No successful data yet | A pending region that preserves the meaningful page structure | The section boundary. Defer the first promise and assert the empty-state copy is absent. |
| First read fails | A localized failure with a retry action | The boundary that can retry that read. Assert a second request for the same parameters. |
| Prior success, refresh fails | Earlier data or earlier empty result with a visible freshness warning when it affects the decision | The data section. Test earlier empty and populated results separately. |
| Independent child read fails | Its neighboring successful content stays usable | The smallest independently actionable section. Verify keyboard focus and the retry target. |
| Filters yield zero | A filter-specific explanation and a clear/reset action where applicable | The feature's product semantics. Contrast in tests with a new account that has no records. |
| Several reads support a conclusion | The overall conclusion waits for every required result, while ready sections can render | A named readiness calculation. Settle the reads in both orders. |

Use the same criteria for hand-written picker states and Suspense boundaries. A picker embedded inside an active dialog often needs to keep the draft, trigger and other fields available when its options fail. Wrapping the entire dialog in a boundary can hide precisely the state the user needs.

### Forms and writes

1. **Parse at the boundary.** Use the shared field constraints for persisted values. A local input schema can allow an empty string while editing and map it to null on submit. Make this conversion explicit and tested. If the translated resolver already produces the normalized value, use its typed output.
2. **Own the draft.** Establish the record ID and an initial saved snapshot. For a same-record refresh, adopt untouched fields and keep dirty fields. On identity changes, follow the feature's deliberate reset or discard policy. Match server field errors to the submission they describe.
3. **Own the response.** Track request identity per target for independent writes. An old callback cannot clear the pending state of a newer mutation. Preserve idempotency keys across uncertain retries where the API supports them.
4. **Make time testable.** Compare instants for deadlines and convert explicitly for local dates. Pass the current instant and zone to pure helpers. Include daylight-saving transitions when testing any code that says today, tomorrow or yesterday.
5. **Protect interaction.** Test keyboard submission, cancellation and repeated selection, the target of focus after a dialog closes, and what happens when the component unmounts while a request is outstanding. Use deterministic deferred promises for reordering.

### Rendering, performance and accessibility

The browser kit's QueryState announces loading and supplies retry/reset behavior. Preserve that when composing a new variant. Use existing replay and render-budget tests around the composer and sessions sidebar. Introduce a performance claim only with a trace or a count of the actual affected rows. A minute clock in a one-line timestamp and a minute clock in an entire inbox have different costs. Measure their subscribers independently. A compiler success count cannot demonstrate the behavior of either clock.

The first-load margin is 4.4 KB gzipped. For a proposed shared chat abstraction, compare the entry chunk, initial dependency graph and lazy chunk sizes before and after the move. Keep terminal and chart dependencies reachable only from routes that need them when feasible. Exercise initial navigation and a subsequent route change. A smaller initial bundle can still leave an expensive transition.

For an authenticated visual follow-up, capture Analytics Models pending/populated, Bots Activity partial/error, Profile dirty/save-failure and Cloud Continue no-host/lookup-failure. Compare phone and desktop, light and dark. Check visible focus, retry labels, reduced-motion handling and whether a late update moves a focused control. Those are acceptance tests for later changes.

## 5. Implementation order and documentation

| Order | Change | Exit criterion |
| --- | --- | --- |
| 1 | Separate behavioral fixes for profile refresh, Gmail rename, watch intent, WhatsApp selection, Tasks submission and shortcut ownership | Each original input fails before the fix and passes afterwards. Compare payloads and rendered state. |
| 2 | Correct host discovery, task-picker retry, activity readiness and refresh states for Artifacts and bot gateways | Cover pending, first failure, cached empty, refresh failure and recovery at the owning boundary. |
| 3 | Fix one-time date defaults, calendar identity and stale page ranges, then align the Models skeleton | Exercise both clock changes, coincident triggers and deletion of a final row. Compare pending and populated panel order. |
| 4 | Simplify AI Limits and automation breakdown | Preserve translated output and destinations with representative fixtures. Add an objective nested-conditional rule with passing and failing examples. |
| 5 | Pilot the Automations table family, then validate placement with the project editor and Bots composer | Move files separately from behavior changes. Update structure fixtures and the scaffold. Compare keyboard behavior, render budgets and bundle size. |
| 6 | Document the proven conventions and migrate other features incrementally | Publish one worked example each for a read boundary, optimistic toggle, editable form, chart projection and chat component. Keep the code examples executable. |

Start with the profile draft fixture because the observed consequence is lost user input and the change has a narrow owner. The date-default change is independent. Directory moves and design-system promotions become easier to verify after the behavioral checks are in place.

### Cross-check with the API specification

- **Query completeness.** Web components should receive enough metadata to distinguish exhaustion, partial pages and failed reads. A frontend limit can hide data a backend endpoint cannot page. Coordinate public list changes with the consumer query and the visible “more” behavior.
- **Time and money.** Transmit exact values under the agreed wire contracts. Put exact arithmetic in the appropriate shared owner and localized presentation in the platform kit. Use a calendar-day operation for schedule defaults. Test both producer and consumer examples before a type migration.
- **Mapping.** A generated response → product entity conversion belongs in the consumer repository. Product entity → chart projection can be a feature-local pure function. Rendered JSX, translated labels and navigation belong at the presentation boundary. Owning a transformation does not require adding a mapper class.
- **Bots SDK.** Consume portable execution events through a product adapter. Render them in the console through existing transcript and status primitives. A design-system component must be usable with plain view data. It should never require a bot engine or a session connection to render.
- **Documentation.** Record the decision where the code lives. Give future contributors a directory example, an ownership decision table, a broken fixture and a passing fixture. Keep repository-wide migration decisions separate from individual cleanup reviews.

## Appendix · Feature inventory

Counts describe tracked-source layout at the reviewed revision. Source counts include TS and TSX outside test directories. Test counts below count spec files, and differ from the earlier assertions total. Components and sections count source files under those kinds. They indicate navigation cost rather than complexity or coverage.

| Feature | Source files | Components | Sections | Forms | Spec files |
| --- | ---: | ---: | ---: | ---: | ---: |
| analytics | 84 | 24 | 28 | 0 | 12 |
| artifacts | 19 | 6 | 5 | 0 | 1 |
| auth | 14 | 2 | 1 | 4 | 2 |
| automations | 70 | 29 | 19 | 1 | 7 |
| bots | 329 | 100 | 91 | 10 | 66 |
| calendar | 35 | 4 | 12 | 1 | 6 |
| cloud-agents | 5 | 1 | 1 | 1 | 1 |
| hosts | 22 | 4 | 5 | 1 | 4 |
| inbox | 61 | 13 | 21 | 1 | 14 |
| installations | 4 | 1 | 0 | 0 | 1 |
| mail | 12 | 1 | 4 | 1 | 0 |
| organizations | 7 | 0 | 1 | 0 | 4 |
| profile | 21 | 2 | 10 | 4 | 1 |
| projects | 40 | 9 | 13 | 0 | 8 |
| public | 10 | 2 | 2 | 0 | 0 |
| pull-requests | 19 | 4 | 9 | 0 | 2 |
| release | 4 | 1 | 2 | 0 | 0 |
| sessions | 287 | 80 | 75 | 0 | 87 |
| tasks | 99 | 21 | 26 | 8 | 17 |
| telegram | 14 | 4 | 3 | 1 | 0 |
| whatsapp | 34 | 11 | 9 | 3 | 1 |
