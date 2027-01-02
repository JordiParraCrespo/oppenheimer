# @oppenheimer/web-showcase

## 0.3.0

### Minor Changes

- 73ce336: Port the 2026-10-13 evening export: `BotExchange` and `ProposedFile` in the chat's cards, `ComposerApproval` fused onto the composer through its new `above` slot, `BotItem`'s `needsInput`, `SidebarProjectHeader`'s eyebrow tone and `marker`, `SidebarEmptyCard`, `TemplateTiles` and a centred `ChatEmptyState`.
- 663e8ed: The 2026-10-13 export's new components. Settings controls: `Switch`,
  `PillGroup` (one value or a set) and `NumberStepper`. Share: `PeoplePicker`
  with `PersonChip`, and `AccessList`. Plan: `MilestoneTimeline` and
  `MilestoneGlyph`, `FacetSelect`, `DateRangePicker`, `AreaChart` and
  `CalendarAccountList`. Employees: `BotItem` (and `SortableBotItem`),
  `AvatarPicker`, `RoutineCard`, `SettingsListRow`, `SettingsAddRow` and
  `SettingsTopBar`. The agent chat, one file per family of the Chat Components
  inventory: transcript, work and tools, cards, dividers and status, the
  composer stack, decisions, composer extras and the header. Adds the
  `--selected-fg` token and the `shimmer` and `caret` animations.
- d4606c6: Pull requests on the 2026-10-13 screens, without the chat and the review
  agent.

  - `@oppenheimer/shared`, `@oppenheimer/api`, `@oppenheimer/api-client`: a
    review's verdict is `comment`, `approve`, `approve_and_merge` or
    `request_changes`. `approve` only approves now; `approve_and_merge`
    merges at once when GitHub allows it and otherwise turns on GitHub's
    auto-merge, answering `{ merged, autoMerge }`. The queue is ordered by
    lane (Deep first) and then the longest wait, and the path to merge is
    three gates (checks, conflicts, merge).
  - `@oppenheimer/frontend-consumer`: `ReviewOutcome`; the activity read
    (`usePullRequestActivity`) is removed.
  - `@oppenheimer/web`: a pull request is Description and Changes (a link to
    `?view=briefing` opens the description); the queue filters by repository,
    Difficulty, Checks and Waiting, with `j`/`k`, Enter and `/`; Review opens
    the changes; Settings → Watched repositories is where watching is set.
  - `@oppenheimer/design-system-web`: `MergePath` is the one-row status strip;
    `PullRequestTable` folds in three widths (1080px, 720px); `ChipSelect`
    options take a `count`. `FactTile`, `FactGrid`, `DiffCommentLink` and the
    Stepper's horizontal orientation are removed.
  - `@oppenheimer/translations`: the new queue, review, Settings and toast
    copy; the briefing, rail, activity and lane-reason keys are removed.

### Patch Changes

- e711f5c: Add a host leads with the agent prompt, in onboarding and in the console's
  dialog, as the 2026-10-13 design export draws it.

  - `@oppenheimer/frontend-web`: `PairingChrome` is agent first: the agent
    prompt in a card with Copy prompt (its text behind a fold), the token line
    with "Install manually instead" across from it (the install command on
    one line with its Copy, and the installer's digest), and a Connection
    list — Runner installed with its version, then Host connected with the
    machine's name and OS. The two folds are `Disclosure`s; the chrome's
    root carries `data-layout`, and each part sizes itself from it, so
    `PairingToken`, `PairingInstruction` and `PairingStatus` lose their
    `layout` prop. `PairedMachine` gains `runnerVersion`.
  - `@oppenheimer/web`: the onboarding step puts Continue, Skip for now and
    its note on one row; the dialog's copy follows the export.
  - `@oppenheimer/design-system-web`: `Disclosure`'s doc no longer names Add
    a host.
  - `@oppenheimer/web-showcase`: the Add a host demo draws the same column.
  - `@oppenheimer/translations`: `hosts.pairing` gains `manual`,
    `manualLead`, `connection`, `installWaiting`,
    `installed` and `connected`; `copyPrompt` reads "Copy prompt";
    `copyCommand` and `inspect` are removed. `hosts.add.description`,
    `onboarding.flow.host.description` and `skipNote` follow the export.

- f09b6b3: Bots: a session a bot starts is one click away in its chat.

  - `@oppenheimer/backend-agents`: a tool's result may carry `data`, what the
    call made, which the model never reads; `tool.finished` hands it back. The
    Claude engine matches it to its call by Claude Code's `claudecode/toolUseId`,
    the OpenAI engine by the SDK's call id.
  - `@oppenheimer/shared`: `sessionId` on `BotMessageEvent`.
  - `@oppenheimer/api`: `start_session` says which session it started as data,
    not only in words. The tool step keeps it (`sessionId` on a step), and an
    approved call keeps it on the approval (`bot_approval."sessionId"`, migration
    `AddBotApprovalSession`) and on the event that reports the yes.
  - `@oppenheimer/api-client`: `sessionId` on `BotToolStepResponseDto` and
    `BotMessageEventResponseDto`.
  - `@oppenheimer/frontend-consumer`: `sessionId` on `BotToolStep`.
  - `@oppenheimer/design-system-web`: an `action` slot on `TraceStep` (at the
    end of the line, outside the fold's trigger) and on `TranscriptDivider`
    (after the label).
  - `@oppenheimer/web-showcase`: both slots in the chat demos.
  - `@oppenheimer/web`: a small Open session button, opening the session in a
    new tab, on the step of the call that started it and on the approval line.
  - `@oppenheimer/translations`: `bots.chat.openSession`.

- b39d40f: Claude Code's model list matches Claude's own picker: Opus 5.5, Fable 5.1, Sonnet 5.5 and Haiku 5.5, then Haiku 4.5, Sonnet 5, Opus 5, Fable 5, Opus 4.8, Opus 4.7, Opus 4.6 and Sonnet 4.6 behind a "More models" row in the engine button.
- 0fed04c: A session's chat shows what a running command last printed, and marks a
  move to another model.

  - `@oppenheimer/frontend-consumer`: `readAgentActivity` also reads the
    shell call in flight above Claude Code's spinner, its last three lines
    (600 characters at most) as `ChatActivity.tail` (`readCommandTail`), off
    the screen of its inline renderer; its fullscreen renderer shows no
    output, so nothing is read there. A transcript line on another model
    than the agent last answered on brings a `model` step before what it
    wrote; Claude Code's `<synthetic>` lines name no model.
  - `@oppenheimer/web`: the running command's live row has the tail under
    it, for that command only, until its result lands; a model change is a
    `ChatMarker` ("Model changed to Haiku 5"), kept when the turn folds.
  - `@oppenheimer/design-system-web`: `ToolCallTail`, a three-line window
    of a command's last output under its `ToolCallLive`.
  - `@oppenheimer/translations`: `sessions.chat.notice.model`.
  - `@oppenheimer/web-showcase`: the Work and tools demo draws a tail.

- fa1a47b: No page breadcrumbs in the console: a page under a parent opens on a Back
  pill alone.

  - `@oppenheimer/web`: a project's page opens with the Back pill to Projects
    instead of a breadcrumb; an automation, Add a host and a host's Desktop
    drop the breadcrumb under their Back pill.
  - `@oppenheimer/design-system-web`: `PageHeaderCrumbs` and `PageHeaderHere`
    are removed.
  - `@oppenheimer/web-showcase`: the PageHeader demos lose their crumbs.
  - `@oppenheimer/translations`: `common.breadcrumb`,
    `automations.detail.crumb` and `hosts.add.crumbHosts` are removed.

- a176e15: Another bot's answer in a bot's chat ("Oppie replied") now arrives folded to its lead line, with a chevron to open it, instead of spreading its whole text across the transcript. The design system's new `BotExchangeFoldTurn` (a `BotExchangeTurn` that folds, with `defaultOpen`) draws it; a message from another bot still shows in full.
- a6d67d7: Plan's calendar and tasks follow the 2026-11-08 `Tasks` frame.

  - `@oppenheimer/web`: the calendar opens on Day, with Week and Month beside
    it (`?view=`, `?date=`): the hours from 07:00 to 22:00 under an All day
    row, where an event or a task due at a time is dropped on a half hour to
    move there, and an empty half hour opens New event at that time. Plan
    gains To do (`/plan/todo`), one day's tasks with what is overdue, ticked
    and added in place.
  - `@oppenheimer/design-system-web`: `AgendaCalendar` (with `agendaSlot` and
    `agendaSlotId`) and `TodoRow`, `TodoRowAdd`, `TodoRowSkeleton`;
    `MonthCalendar` takes `onOpenDay`.
  - `@oppenheimer/frontend-web`: `isoWeek`.
  - `@oppenheimer/translations`: `calendar.header` gains the views and the
    week eyebrows, `calendar.grid.allDay`; `tasks.nav.todo` and `tasks.todo`.
  - `@oppenheimer/web-showcase`: the AgendaCalendar and TodoRow demos.

- 9871b11: Plan's board drops the Later column and gains In review, between In
  progress and Done: `TASK_STATUSES` is `todo`, `doing`, `review`, `done`.
  A migration moves every task in Later to the end of To do, in its order,
  and bumps its version. Attaching a session still moves a task in To do to
  In progress. The CLI's and MCP server's status choices, the bots' plan
  tools and `tasks.columns` follow.
- 0079b26: To do's rows reorder by dragging the six-dot grip at their right end; the
  order is kept per day on this device.

  - `@oppenheimer/design-system-web`: `SortableTodoRow`; `TodoRow` draws its
    `children` last on the row.
  - `@oppenheimer/translations`: `tasks.todo.reorder`.
  - `@oppenheimer/web-showcase`: the To do demo reorders.

- 5c8b948: Projects: pick several project cards and delete them at once. `ProjectCard`
  takes an optional checkbox (`select`, `selected`, `selecting`).
  The kit gains `useMultiSelection` (the Inbox's, moved) and
  `BulkConfirmDialog`, which the Tasks board's delete now uses too.
- cad5a92: The console's Pull requests section is removed: the rail item, the queue, the review deck, the pull request page and its brief, the For review list and the bots placed there, and the phone's Pull requests screen. Analytics → GitHub and Settings → Watched repositories stay, and so do the Inbox's PR cards, which now open on GitHub. Review sessions bots start are listed in Sessions.

  - `@oppenheimer/shared`: `BOT_SECTIONS` no longer has `pulls`; a migration removes it from every bot.
  - `@oppenheimer/api`: the endpoints only the removed pages called are gone (a pull request, its files, comments, activity and brief, submitting a review, adding a comment, starting and listing review sessions). Saving the utility model needs `bots:write` and `sessions:read`; it writes session titles only.
  - `@oppenheimer/design-system-web`: `DiffFileTree`, `MergePath`, `PullRequestHeader`, `PullRequestTable` and its rows, `ReviewDecision` and `SubmitReviewButton` are removed; `DiffView` draws a unified patch only.
  - `@oppenheimer/frontend-web`: `PaneBar` is no longer exported.
  - `@oppenheimer/frontend-mobile`: `TabPlaceholder` is removed.

- fe61b51: Sharing a session follows the `ShareSession` design:
  one share per session
  at one address, `/s/<slug>`, for named people or anyone signed in; view, or
  write for named people for 24 hours at most. The Share dialog opens from a
  row's menu and the terminal's status line, and the guest page is one bar
  and the terminal. The share-link routes are replaced by
  `GET`/`PUT`/`DELETE /v1/sessions/{id}/share` and
  `PATCH /v1/sessions/{id}/share/people`; existing links are dropped. The
  design system gains `RadioGroupCard` (with `columns` on `RadioGroup`) and an
  `actions` slot on `SessionPaneHeader`.
- 8283986: To do's rows are picked up by the pointer anywhere on the card, not only by
  the six-dot grip; the done toggle never lifts the row, and a press on the
  title that moves under 5px is still a click that opens the task. The grip stays the keyboard's handle and,
  on a touch screen, the part that drags instead of scrolling.

  - `@oppenheimer/design-system-web`: `useSortableItem` returns its
    `listeners`, so a surface can put the pointer's on a box bigger than the
    handle; `SortableTodoRow` puts it on the row.
  - `@oppenheimer/web-showcase`: the TodoRow entry says so.

- a69aa94: TODO knows about agents.

  - `@oppenheimer/web`: a task on TODO that an agent is working on (a session
    running or queued, none waiting on the person) moves to a "With agents"
    section under the list, with its session's chip; the others with sessions
    stay on the list marked waiting on you, failed, ready to review (the In
    review column only) or agent stopped. The header's "left" and the
    sidebar's TODO count leave out what is with agents. Each open row has a
    Move button (Tomorrow, or a day picked on a month) that sets its TODO
    day, except a task its deadline holds on the day shown.
  - `@oppenheimer/design-system-web`: `DatePicker` takes the caller's own
    trigger as `children` (an `IconButton` on a row); the month and the quick
    picks are the same.
  - `@oppenheimer/translations`: the board's first column reads "Not started"
    ("Sin empezar"), the dialog's day field "TODO day" ("Día en TODO"), and
    "on TODO since {{date}}"; `tasks.todo` gains `withAgents`, `mark.*`,
    `move`, `moveTitle` and `moveFailed`.
  - `@oppenheimer/web-showcase`: the board's first column is Not started, and
    the DatePicker spec shows an icon trigger.
  - `@oppenheimer/shared`: the bots' bundled guide follows the user guide's
    TODO page.

- 3f04f21: Code no app used is gone. The web design system drops `MilestoneCard`, `NumberStepper`, `SessionPaneHeader` and `TemplateGrid` with their parts, which only the showcase drew. `@oppenheimer/backend-i18n` drops `relativeShort`, `relativeLong`, `dayBucket` and `isoDay`; `format` still writes a date or a relative time. The package `@oppenheimer/backend-engine`, a second name for `@oppenheimer/agents-sdk`, is removed. No screen, route or email changes.
- 27f034a: The wordmark stands alone: the console's brand row and the auth and public
  pages show "Oppenheimer" without the "Console" suffix. `Wordmark` loses its
  `product` prop, `BrandLogo` is gone (the auth and public chrome draw
  `Wordmark` directly), `AuthLayout` loses its `product` prop, and the
  `common.product` key is gone from the catalogs.
- Updated dependencies [414bd14]
- Updated dependencies [1c78fe2]
- Updated dependencies [5fb9f31]
- Updated dependencies [6bc01b2]
- Updated dependencies [598ccd9]
- Updated dependencies [9b85616]
- Updated dependencies [9f58718]
- Updated dependencies [14a6784]
- Updated dependencies [1fb0482]
- Updated dependencies [e21cc53]
- Updated dependencies [a735700]
- Updated dependencies [54dac16]
- Updated dependencies [f5221ca]
- Updated dependencies [e8f0737]
- Updated dependencies [3fa9fa1]
- Updated dependencies [53b5ffe]
- Updated dependencies [c07acf4]
- Updated dependencies [b295c27]
- Updated dependencies [8d6958c]
- Updated dependencies [e17a4c6]
- Updated dependencies [bfb4d0d]
- Updated dependencies [01e7291]
- Updated dependencies [8a61e25]
- Updated dependencies [d26797d]
- Updated dependencies [d7d9fa7]
- Updated dependencies [58a78a4]
- Updated dependencies [53c25da]
- Updated dependencies [de6ee5d]
- Updated dependencies [891e03b]
- Updated dependencies [cb47283]
- Updated dependencies [404b018]
- Updated dependencies [00d1b78]
- Updated dependencies [61baeca]
- Updated dependencies [f2db654]
- Updated dependencies [6f1800c]
- Updated dependencies [2d6893c]
- Updated dependencies [af23504]
- Updated dependencies [4a72dba]
- Updated dependencies [fa75eb8]
- Updated dependencies [e711f5c]
- Updated dependencies [a602949]
- Updated dependencies [7daf5b3]
- Updated dependencies [e265d10]
- Updated dependencies [0df0362]
- Updated dependencies [766277c]
- Updated dependencies [a357700]
- Updated dependencies [65239ad]
- Updated dependencies [4158d80]
- Updated dependencies [9cfd33b]
- Updated dependencies [891a1e9]
- Updated dependencies [a5ab145]
- Updated dependencies [24f0894]
- Updated dependencies [fd6277d]
- Updated dependencies [b86a73d]
- Updated dependencies [27932b3]
- Updated dependencies [4893e54]
- Updated dependencies [e1af39c]
- Updated dependencies [9752641]
- Updated dependencies [db4efe1]
- Updated dependencies [164e75c]
- Updated dependencies [0594e44]
- Updated dependencies [566f850]
- Updated dependencies [e4aeb91]
- Updated dependencies [7b5c7b3]
- Updated dependencies [c9aa79c]
- Updated dependencies [7b0e91d]
- Updated dependencies [1d57cbf]
- Updated dependencies [43193e4]
- Updated dependencies [6548ae9]
- Updated dependencies [a2d35a8]
- Updated dependencies [dfd07de]
- Updated dependencies [e75f5fd]
- Updated dependencies [bb76bed]
- Updated dependencies [50be89a]
- Updated dependencies [4c29edf]
- Updated dependencies [1df2b19]
- Updated dependencies [7944eae]
- Updated dependencies [2df8f16]
- Updated dependencies [172b7ab]
- Updated dependencies [db21b92]
- Updated dependencies [50429c4]
- Updated dependencies [1897c8a]
- Updated dependencies [4c75b47]
- Updated dependencies [344ce8c]
- Updated dependencies [d314623]
- Updated dependencies [d5d4fd4]
- Updated dependencies [c5c09d0]
- Updated dependencies [3b123c6]
- Updated dependencies [1819aa6]
- Updated dependencies [56e6932]
- Updated dependencies [8b5b8b6]
- Updated dependencies [4d7fcfc]
- Updated dependencies [be15bdc]
- Updated dependencies [38ffaaf]
- Updated dependencies [e315b92]
- Updated dependencies [4fadd8f]
- Updated dependencies [b6576e2]
- Updated dependencies [a51a958]
- Updated dependencies [fb3681f]
- Updated dependencies [089b66c]
- Updated dependencies [b283349]
- Updated dependencies [cfa236a]
- Updated dependencies [434deea]
- Updated dependencies [0d83e40]
- Updated dependencies [08bb08b]
- Updated dependencies [9ccced3]
- Updated dependencies [6568fab]
- Updated dependencies [a7c8731]
- Updated dependencies [c4b0995]
- Updated dependencies [f82be04]
- Updated dependencies [147ff65]
- Updated dependencies [be941d8]
- Updated dependencies [b639f26]
- Updated dependencies [4faf606]
- Updated dependencies [9a541c0]
- Updated dependencies [4fb1e39]
- Updated dependencies [3d54930]
- Updated dependencies [18e4a35]
- Updated dependencies [7f18bbe]
- Updated dependencies [8fc6c25]
- Updated dependencies [39dbe36]
- Updated dependencies [f46ca03]
- Updated dependencies [12f7243]
- Updated dependencies [d2ff254]
- Updated dependencies [f1419bc]
- Updated dependencies [bd4e1af]
- Updated dependencies [502a40c]
- Updated dependencies [ac929fa]
- Updated dependencies [5dfebed]
- Updated dependencies [7cd821a]
- Updated dependencies [e338973]
- Updated dependencies [87d0f96]
- Updated dependencies [39d9703]
- Updated dependencies [59809f9]
- Updated dependencies [060dabb]
- Updated dependencies [a23f236]
- Updated dependencies [e0047a2]
- Updated dependencies [f09b6b3]
- Updated dependencies [8a083c9]
- Updated dependencies [3dbe5f1]
- Updated dependencies [24ca7aa]
- Updated dependencies [629ea1d]
- Updated dependencies [bc448db]
- Updated dependencies [581c202]
- Updated dependencies [6af341b]
- Updated dependencies [8278d9c]
- Updated dependencies [73ebf15]
- Updated dependencies [ad1c673]
- Updated dependencies [fcb29f7]
- Updated dependencies [4d13159]
- Updated dependencies [9716225]
- Updated dependencies [0f9c3ca]
- Updated dependencies [5394ae9]
- Updated dependencies [d5ebd8d]
- Updated dependencies [419f41c]
- Updated dependencies [2fcdc50]
- Updated dependencies [9ddd8a1]
- Updated dependencies [db2a91a]
- Updated dependencies [2128771]
- Updated dependencies [e72f2cd]
- Updated dependencies [f93ffbe]
- Updated dependencies [3223f4b]
- Updated dependencies [37aa5ce]
- Updated dependencies [8b529a9]
- Updated dependencies [c11f8a3]
- Updated dependencies [8baff58]
- Updated dependencies [dd0c3fc]
- Updated dependencies [8fdb715]
- Updated dependencies [9f858e0]
- Updated dependencies [b39d40f]
- Updated dependencies [8d5efcd]
- Updated dependencies [2bcf3fd]
- Updated dependencies [e32a96e]
- Updated dependencies [33cb1d8]
- Updated dependencies [55acf65]
- Updated dependencies [3230edb]
- Updated dependencies [2660c56]
- Updated dependencies [f6a81a2]
- Updated dependencies [61f1092]
- Updated dependencies [dc67559]
- Updated dependencies [0fed04c]
- Updated dependencies [340ec45]
- Updated dependencies [a956535]
- Updated dependencies [6eb8d65]
- Updated dependencies [331d29f]
- Updated dependencies [ac2833a]
- Updated dependencies [d0d73b6]
- Updated dependencies [c7f6935]
- Updated dependencies [deed6ec]
- Updated dependencies [b05c825]
- Updated dependencies [73ce336]
- Updated dependencies [663e8ed]
- Updated dependencies [f6e53ad]
- Updated dependencies [c1161c5]
- Updated dependencies [e8fd98c]
- Updated dependencies [bc588d1]
- Updated dependencies [3666563]
- Updated dependencies [defa0ce]
- Updated dependencies [47e4398]
- Updated dependencies [fc246b3]
- Updated dependencies [468e614]
- Updated dependencies [55074ef]
- Updated dependencies [aff2cca]
- Updated dependencies [281c31e]
- Updated dependencies [d8b6b7a]
- Updated dependencies [17e4cd5]
- Updated dependencies [170ce4c]
- Updated dependencies [caa731f]
- Updated dependencies [1144fea]
- Updated dependencies [d68e9c4]
- Updated dependencies [ca49751]
- Updated dependencies [231fb59]
- Updated dependencies [4812698]
- Updated dependencies [d577bfe]
- Updated dependencies [f5b1118]
- Updated dependencies [bdc964b]
- Updated dependencies [5ea6f96]
- Updated dependencies [66dac20]
- Updated dependencies [500ddd1]
- Updated dependencies [7de52be]
- Updated dependencies [33cb1d8]
- Updated dependencies [ab9a6f4]
- Updated dependencies [3e1fa7d]
- Updated dependencies [aeeb48b]
- Updated dependencies [af020b8]
- Updated dependencies [666430d]
- Updated dependencies [d264253]
- Updated dependencies [291469b]
- Updated dependencies [fda123f]
- Updated dependencies [a74c86a]
- Updated dependencies [fcd2202]
- Updated dependencies [966de10]
- Updated dependencies [24164cd]
- Updated dependencies [48da240]
- Updated dependencies [1484bc6]
- Updated dependencies [dd3acdd]
- Updated dependencies [b45eaa5]
- Updated dependencies [cca8cfb]
- Updated dependencies [60fe272]
- Updated dependencies [25088d1]
- Updated dependencies [aac0c9c]
- Updated dependencies [7c0a70c]
- Updated dependencies [35f32be]
- Updated dependencies [c63402e]
- Updated dependencies [77bc982]
- Updated dependencies [f308cb9]
- Updated dependencies [1704898]
- Updated dependencies [4bc2e95]
- Updated dependencies [2214b16]
- Updated dependencies [18eda7f]
- Updated dependencies [bdd804d]
- Updated dependencies [52f709b]
- Updated dependencies [008609b]
- Updated dependencies [db0659e]
- Updated dependencies [d2644b5]
- Updated dependencies [fa1a47b]
- Updated dependencies [5567326]
- Updated dependencies [7765fca]
- Updated dependencies [4e2dd1d]
- Updated dependencies [cafbb53]
- Updated dependencies [f3346cb]
- Updated dependencies [5a179b2]
- Updated dependencies [72594f2]
- Updated dependencies [0bfb90c]
- Updated dependencies [5a19d4e]
- Updated dependencies [5ecd83f]
- Updated dependencies [5c1c275]
- Updated dependencies [bb8df3a]
- Updated dependencies [9f1bb25]
- Updated dependencies [0ed584c]
- Updated dependencies [11265d7]
- Updated dependencies [74de34a]
- Updated dependencies [814aa6c]
- Updated dependencies [5b48b5e]
- Updated dependencies [9b0c57f]
- Updated dependencies [6bb3a80]
- Updated dependencies [a3cf769]
- Updated dependencies [aeb2665]
- Updated dependencies [a3a780b]
- Updated dependencies [a176e15]
- Updated dependencies [1496a5f]
- Updated dependencies [749cf21]
- Updated dependencies [da6226c]
- Updated dependencies [ea1c999]
- Updated dependencies [3b5d381]
- Updated dependencies [2530f25]
- Updated dependencies [2895d4f]
- Updated dependencies [a6d67d7]
- Updated dependencies [f358ebc]
- Updated dependencies [723089c]
- Updated dependencies [88f61b5]
- Updated dependencies [9871b11]
- Updated dependencies [bf71f50]
- Updated dependencies [250c8d6]
- Updated dependencies [0079b26]
- Updated dependencies [5c8b948]
- Updated dependencies [0f2f802]
- Updated dependencies [a80436f]
- Updated dependencies [fddc4ed]
- Updated dependencies [fa85016]
- Updated dependencies [d4606c6]
- Updated dependencies [0b173cc]
- Updated dependencies [cad5a92]
- Updated dependencies [0a0c8a4]
- Updated dependencies [50cbfa3]
- Updated dependencies [19d77e6]
- Updated dependencies [1dbae54]
- Updated dependencies [6917f62]
- Updated dependencies [473a7f5]
- Updated dependencies [6168d0e]
- Updated dependencies [71d4e51]
- Updated dependencies [dee294e]
- Updated dependencies [8b772b8]
- Updated dependencies [30766fc]
- Updated dependencies [e7c1083]
- Updated dependencies [d69ddc4]
- Updated dependencies [e511fb2]
- Updated dependencies [d687bfd]
- Updated dependencies [b3b6805]
- Updated dependencies [45604ff]
- Updated dependencies [d687bfd]
- Updated dependencies [aa92290]
- Updated dependencies [2c0fbb5]
- Updated dependencies [ea93480]
- Updated dependencies [c461e78]
- Updated dependencies [45d642b]
- Updated dependencies [fe61b51]
- Updated dependencies [ec96195]
- Updated dependencies [b77c9e0]
- Updated dependencies [af1ef4f]
- Updated dependencies [341cafa]
- Updated dependencies [1f7f57b]
- Updated dependencies [ac71ace]
- Updated dependencies [434eb38]
- Updated dependencies [6125030]
- Updated dependencies [04b0f76]
- Updated dependencies [b5a9490]
- Updated dependencies [1f8e6a7]
- Updated dependencies [2d8a637]
- Updated dependencies [0dc77eb]
- Updated dependencies [61a94c0]
- Updated dependencies [d7c0289]
- Updated dependencies [d01762f]
- Updated dependencies [c131412]
- Updated dependencies [92664dc]
- Updated dependencies [2e2e0f8]
- Updated dependencies [a276d29]
- Updated dependencies [dd40ea3]
- Updated dependencies [989529f]
- Updated dependencies [d2df32e]
- Updated dependencies [55f82ea]
- Updated dependencies [a58c432]
- Updated dependencies [f384b6a]
- Updated dependencies [75d050f]
- Updated dependencies [514fce1]
- Updated dependencies [b589f09]
- Updated dependencies [15fa91e]
- Updated dependencies [48349c5]
- Updated dependencies [f90bc04]
- Updated dependencies [205d67a]
- Updated dependencies [019d67c]
- Updated dependencies [f8eda6e]
- Updated dependencies [db4ae58]
- Updated dependencies [13374f0]
- Updated dependencies [a68c88c]
- Updated dependencies [8eeb663]
- Updated dependencies [68c0bc4]
- Updated dependencies [113edcb]
- Updated dependencies [f295579]
- Updated dependencies [096c574]
- Updated dependencies [8283986]
- Updated dependencies [a69aa94]
- Updated dependencies [d5cdd5e]
- Updated dependencies [ec55a80]
- Updated dependencies [938b0de]
- Updated dependencies [cdbc3fc]
- Updated dependencies [6d57010]
- Updated dependencies [34dcb86]
- Updated dependencies [e96528e]
- Updated dependencies [fbb7195]
- Updated dependencies [5aab64b]
- Updated dependencies [3f04f21]
- Updated dependencies [2d187ed]
- Updated dependencies [f7fd8bc]
- Updated dependencies [8da03fc]
- Updated dependencies [cf50079]
- Updated dependencies [8fef0a2]
- Updated dependencies [a56308b]
- Updated dependencies [06b40ca]
- Updated dependencies [07e5f9b]
- Updated dependencies [3da961d]
- Updated dependencies [a573d78]
- Updated dependencies [62bef8b]
- Updated dependencies [5b1c52a]
- Updated dependencies [2f80e64]
- Updated dependencies [1af8fa3]
- Updated dependencies [4ee069d]
- Updated dependencies [edcc92d]
- Updated dependencies [90cf44b]
- Updated dependencies [27f034a]
- Updated dependencies [3452269]
- Updated dependencies [d3fbf81]
- Updated dependencies [ae0d61d]
- Updated dependencies [718613c]
- Updated dependencies [3029900]
- Updated dependencies [8cbfa3c]
  - @oppenheimer/shared@0.4.0
  - @oppenheimer/design-system-web@1.0.0

## 0.2.0

### Minor Changes

- 9431938: The design system draws a session's host going offline and coming back
  (a banner in the status bar's place by default, a card over the scrollback
  as the other form), the command to copy that brings it back, an offline
  host's detail on Settings, and a pane that takes dropped files.
- 08d42f1: A generic drag layer, and Plan in the design system: the task board and
  goals, the month calendar, the date picker and the session pane's header.
  `PageHeaderRow` takes a `display` size.
- 121d28a: Pull requests in the design system: the queue, a pull request's briefing
  and review decision, the diff with its comments and file tree (on
  @pierre/diffs and @pierre/trees), file-type marks, the review analytics'
  charts, and a rail the reader can reorder. `SegmentedControl` takes `md`
  and `lg` sizes and item counts; `StatusDot` gains the gate states
  `passing`, `blocked` and `waiting`; `Badge` gains `strong` and `soft`;
  `Stepper` lays out horizontally; `RadioGroup` is new; the dark chart teal and violet moved to
  pass colour-blind separation.

### Patch Changes

- c983201: The sidebar's sessions reorder by dragging, inside a project or into another
  one (`SortableSessionItem`). A sortable row that is also a link picks up on
  Space so Enter still opens it, and the screen reader is told so
  (`useSortableControl`).
- c05c4ff: - The shell frames a page at the route's measure: `staticData.pane` is a size
  of `EditorPageBody`, or `full`. `measure` is gone.
  - `EditorPageBody` takes `size` instead of `wide`; `TaskBoard`'s `gutter` prop
    is gone.
- 473557a: - `EditorPageBody`'s `size` is a measure the export repeats: `status`,
  `composer`, `narrow`, `wide`, `board`, `fluid`. A child opts in to the
  frame's edge with `data-bleed`.
  - The shell frames the page; `EditorPage` paints no ground.
  - `staticData.pane` may be a function of the route's search.
  - The kit adds `PaneBar` and `usePaneDrop`; the design system exports
    `DropOutline`.
- c237a5f: The console's sidebar reorders by dragging: a project by its header among
  the others (`SortableSidebarProjectGroup`), and a session within its project
  or into another one, which moves it there. The order is kept on the device,
  and the sort menu gains Custom order, its new default.
  `useSortableGroups` tells `onChange` when a drag settles and hands `onMove`
  the value it settled on; a session write stays pending until the session
  lists have refetched.
- Updated dependencies [27af598]
- Updated dependencies [cb56034]
- Updated dependencies [1a51afc]
- Updated dependencies [eff0947]
- Updated dependencies [f099524]
- Updated dependencies [604707a]
- Updated dependencies [1ed003e]
- Updated dependencies [080641e]
- Updated dependencies [64d3f7a]
- Updated dependencies [f099524]
- Updated dependencies [cb56034]
- Updated dependencies [287d688]
- Updated dependencies [a880b19]
- Updated dependencies [7945f7e]
- Updated dependencies [9431938]
- Updated dependencies [08d42f1]
- Updated dependencies [121d28a]
- Updated dependencies [c983201]
- Updated dependencies [c5437b1]
- Updated dependencies [09cea4c]
- Updated dependencies [f099524]
- Updated dependencies [7ed4e17]
- Updated dependencies [79e30e5]
- Updated dependencies [83f3617]
- Updated dependencies [c078d0d]
- Updated dependencies [8e2de68]
- Updated dependencies [fc0e75d]
- Updated dependencies [94a700e]
- Updated dependencies [88f7898]
- Updated dependencies [2202daa]
- Updated dependencies [5bd4a8b]
- Updated dependencies [c05c4ff]
- Updated dependencies [ed28ce2]
- Updated dependencies [d5d310c]
- Updated dependencies [1c2ae71]
- Updated dependencies [473557a]
- Updated dependencies [2dc27d2]
- Updated dependencies [e505b9e]
- Updated dependencies [0918701]
- Updated dependencies [0918701]
- Updated dependencies [a23b14e]
- Updated dependencies [173bb4c]
- Updated dependencies [cefbc53]
- Updated dependencies [9ffae03]
- Updated dependencies [6b943c3]
- Updated dependencies [b32d3b8]
- Updated dependencies [38b511f]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [dcc5fe1]
- Updated dependencies [bbacd49]
- Updated dependencies [5b93fd7]
- Updated dependencies [f099524]
- Updated dependencies [8fab63d]
- Updated dependencies [b2fd6a1]
- Updated dependencies [a566fac]
- Updated dependencies [064c443]
- Updated dependencies [3404cd3]
- Updated dependencies [bb3c4e8]
- Updated dependencies [ca05d90]
- Updated dependencies [f101364]
- Updated dependencies [8f5fd3d]
- Updated dependencies [3e6e3dc]
- Updated dependencies [097956a]
- Updated dependencies [b6676f8]
- Updated dependencies [c237a5f]
- Updated dependencies [b336aae]
- Updated dependencies [4ffcdd6]
- Updated dependencies [1a51afc]
  - @oppenheimer/shared@0.3.0
  - @oppenheimer/design-system-web@0.2.0
