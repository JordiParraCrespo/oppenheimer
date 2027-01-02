# Frontend UI: the component catalog

The rest of the table under "Reach for the design system before writing
markup" in [`.agents/rules/frontend-ui.md`](../rules/frontend-ui.md), split
out so the rule file stays short. Each row is a rule: when you need what the
first column says, use the second, never the third. Read
`packages/frontend/design-system/web/src/index.ts` in full as well.
`pnpm check:ui-catalog` (`scripts/checks/frontend/ui-catalog.mjs`) fails a row whose Use
column names a component that is not a public export, and a design-system
module that no Use column here or in the rule names, unless it opens with
`// uncatalogued: <why>`.

This page lives outside `.agents/rules/` on purpose: a file there without a
`paths` frontmatter would load in every session.

| Need                                  | Use                           | Not                                                   |
| ------------------------------------- | ----------------------------- | ----------------------------------------------------- |
| A command with two ways to read it (Command / Agent prompt) | `CodeBlock layout="panel"` with `tabs` | two `CodeBlock`s, a `SegmentedControl` beside a label |
| Two ways to read one pane (Unified / Split, a range) | `SegmentedControl` | a tab strip, two `Button`s |
| An address checked as you type | `SlugInput` + `FieldDescription tone` | an `Input` with hand-rolled glyphs |
| Label / value facts before moving on | `SummaryCard` | a `Card` of `div`s |
| An onboarding step's opening | `StepHeader` | a hand-built eyebrow row |
| A coding agent's logo | `AgentMark` | an `<img>` of a copied PNG |
| The head of a Claude Code chat | `ClaudeCodeMascot`, once, where the conversation starts | a larger `AgentMark`, a redrawn character |
| A text trigger in the composer's foot row | `ComposerToolButton` | a `Button variant="ghost"` |
| Which agent and model drive a session | `AgentModelSelect` | two pickers |
| How hard the agent thinks | `EffortPicker` | a dropdown of five words |
| What the agent may touch unattended | `PermissionMenu` | a toggle |
| Switching between the console's lists (sessions, routines) | `Rail` | a second `Sidebar`, tabs |
| Which repositories are in a project | `RepositoryAddField` | a `RepositorySelect` in a dialog, a table of checkboxes |
| What each of a project's repositories does in a new session, and from which branch | `RepositoryRowList` | a second `RepositoryAddField`, a table |
| A fold inside a dialog or a step (Defaults, Inspect command and prompt) | `Disclosure` | a chevron button over a `useState`, Base UI's Collapsible directly |
| Pairing a host: the copy buttons, the token line, the instruction, the status | the kit's `PairingChrome`, or its parts with `PairingInstruction` in its `panel` layout | two `CodeBlock`s, a `CodeBlock` alone, a second status row |
| A menu row that opens a pane in place (Appearance, Move to project…) | `DropdownMenuPaneItem` + `DropdownMenuBack` | `DropdownMenuSub` for a two-level pick |
| A note under a form, in any tone | `Callout` | `Alert`, a tinted `div` |
| Views inside one page or pane (Routines / Runs, the queue's scopes, a pull request's Description / Changes, categories, run status) | `PillTabs` with `count` | a tab strip, `SegmentedControl` |
| How a routine page opens | `PageHeader` parts | a hand-built title row |
| A labelled picker in the routine editor | `FieldSelect` | `ChipSelect`, a `<select>` |
| Several labelled picks read as one card (the automation editor's Where it runs is one) | `FieldSelectGroup` + `FieldSelectRow` around a `FieldSelect variant="quiet"` | a stack of labelled `FieldSelect`s |
| A trigger's variable parts | `InlineToken` in a `TokenSentence` | a form of pickers |
| A time or weekday pick | `TimeGrid` in a popover | a `<select>` of hours |
| Runs per day | `RunHistory` | a chart library |
| The routines overview, the runs | `RoutineTable`, `RunsList` | a hand-built `<table>`, cards |
| The bar a console page opens on, with the sidebar toggle | nothing: the shell draws it. With something in it, `staticData.bar: 'own'` on the route and the kit's `PageBar` (`leading`, `title`, `meta`, `status`, `tabs`, `actions`); a toolbar of the screen's own leads with `SidebarToggle` | `ChatHeader` with a toggle of its own, a `useSidebar` button in a feature, an empty `PageBar` |
| A console page (the automations, Plan, Analytics, New session) | the route's `staticData.pane` measure, which the shell frames; `PageBar` for a bar that stays above the page; `EditorPageTop` for a page's tabs; inside Settings, `PageHeader` parts + `RoutineSteps` | `EditorPage` in a route or a screen, a hand-rolled scroll column, a `max-w-*` column of its own |
| A form over the console (New project, Add a host, the automation editor) | a `Dialog` at its `form` or `lg` size, opened through `useConsoleDialog` (`apps/web/src/lib/console.ts`, over the kit's `createDialogSlot`) | a page under a layout route, a `useState` per surface, a width on the caller |
| A settings page's rows | `SettingsGroup` + `SettingsRow` | a form of `Field`s in a `Card` |
| A host on Settings | `HostCard` | a `Card`, a table row |
| What an offline host is holding up, and its fix, on Settings | `HostCard`'s `offline` | an `Alert` under the card |
| A session whose host went offline, reconnects or catches up | `Terminal hostLink={{ phase, host }}` with `HostLinkChrome` in the status bar's place (the banner; the notice form only if the product chose it) | an `Alert` or `ErrorAlert` above the terminal, a hand-built banner |
| A command someone runs on their own machine to fix it | `CommandRow` in a `CommandRowList` | a `CodeBlock` per command, inline `<code>` in a sentence |
| Attaching files by dropping them on a pane | `DropZone` around a `full` pane; on a page the shell frames, the kit's `usePaneDrop` | `dragenter` listeners in a feature, an outline drawn by a screen |
| Moving or reordering things by dragging (cards between columns, an entry to another day, a session to another project, the sidebar's and the rail's order) | the drag layer: `DragProvider` with `SortableGroup` / `SortableItem` or `useDraggable` / `useDroppable`; `SortableSessionItem`, `SortableSidebarProjectGroup` and `SortableRailItem` for the sidebar's sessions and projects and the rail, `useSortableControl` for any other item that is also a link or a button | `draggable` attributes, pointer listeners, dnd-kit imported in a feature |
| Plan's tasks by status | `TaskBoard`, `TaskColumn`, `TaskColumnLoadMore` for a column's next page and `TaskColumnDivider` above its Add task, `TaskCard`, `TaskSessionChip`, `TaskComposer` | a `Card` grid, a table |
| A month with things on its days | `MonthCalendar` (`CalendarEntry` per item) inside the page's `DragProvider` | a grid of `div`s, a calendar library |
| A day or a week on the hours (Plan's Day and Week) | `AgendaCalendar` inside the page's `DragProvider`; `agendaSlot` reads a drop's day and time | a hand-built hour grid, a `MonthCalendar` per day |
| The rail beside Day and Week: the month to jump through, and what comes next | `CalendarMiniMonth` (today in the primary blue, the shown days on a band, a dot per day with something on it) and `CalendarUpNext` | a `DatePicker` left open, a `MonthCalendar` shrunk, a list of `CalendarEntry` chips |
| A task on a day's list (Plan's To do) | `SortableTodoRow` per task in a `SortableGroup` (`TodoRow` for the lifted copy), `TodoRowAdd` under them, `TodoRowSkeleton` while the day loads | a board card, a hand-built row with its own ring |
| Picking a day | `DatePicker` | `<input type="date">`, a `ChipSelect` of dates |
| A page that opens on its own name with a line of counts | `PageHeaderRow size="display"` + `PageHeaderStat`s in `PageHeaderMeta indent={false}` | a hand-built `h1` and a paragraph |
| A review period's numbers | `StatCard` (+ `StatBar`, `StatDelta`), `Panel` | a `Card` of `div`s |
| An analytics page's headline figures (Analytics' tabs) | `KpiTile` in a `KpiGrid` (a `Sparkline` of the figure's days on it; `KpiTileSkeleton` while it loads) | a `StatCard` grid, a `Card` of `div`s, a chart of your own in a tile |
| A list of things with figures beside each, paged or long (Analytics' Sessions, AI and Tools lists) | `FigureTable` in a `Panel`: `FigureTableHead`, a `FigureTableRow` per thing (`FigureTableLabel`, then a `FigureTableCell` per figure, `from` for one that can wait for width), `RunsListFoot` under the rows when paged; `FigureTableRowSkeleton` while it loads | a `BarList` of every row, a hand-built `<table>`, a pager of the feature's own |
| Whether something may go ahead (checks, conflicts, a gate) | `StatusDot` with `passing` / `blocked` / `waiting` | a new state union, a coloured `Badge` |
| One of a few described options | `RadioGroup` + `RadioGroupItem` | a list of `Button`s, a `SegmentedControl` |
| A small panel a control opens in place (a picker, a short form, a search) | `Popover` (`PopoverTrigger`, `PopoverContent`, `PopoverHeader` with `PopoverTitle` and `PopoverDescription`) | a `Dialog` for a few fields, an absolutely positioned `div` |
| A diff | `DiffView` (`colorScheme` from the app's theme) | a `<pre>`, a diff library imported in a feature |
| A file's type mark | `FileIcon` | a copied logo, an extension in text |
| Rendered markdown someone wrote | the kit's `Markdown` inside `Prose` (in a chat, inside `ChatReply`) | `dangerouslySetInnerHTML` into an unstyled `div`, a markdown library imported in a feature |
| Counts over time, shares of a whole, ranked reasons | `BarChart`, `LineChart`, `RingChart`, `BarList` | a chart library, `RunHistory` stretched |
| A choice that exists but cannot be picked now (an offline host) | a `disabled` `ChipSelect` option whose `description` says why | hiding it, an error after the pick |
| A setting that applies the moment it flips | `Switch` | a `Checkbox` with no Save, a `SegmentedControl` of On / Off |
| A short set of values in a form, one or several (For how long, a bot's projects) | `PillGroup` (`multiple` for a set) | `PillTabs`, `SegmentedControl`, a row of `Chip`s with your own state |
| Who a thing is shared with, by name or email | `PeoplePicker` (+ `PersonChip`) | a `ChipSelect` of members, an `Input` and a list of your own |
| Who can open a shared thing, and until when | `AccessList` + `AccessRow` | a `SummaryCard`, a table |
| One facet of a list page's filter (Plan's Project, the queue's Checks) | `FacetSelect` (`pill` or `labelled`) | a `DropdownMenu` with a hand-built trigger, `PillTabs` |
| Plan's Projects, and a project opened from it | `ProjectCard` in a `ProjectCardGrid` (`ProjectCardSkeleton` while it loads); the opened project a `ProjectOverview` of `ProjectOverviewColumn`s of `ProjectPanel`s holding `ProjectMilestoneRow`s and `ProjectTaskRow`s, `ProjectPanelEmpty` when a panel has none, `ProjectOverviewSkeleton` while it loads | a `SettingsListRow` list, a `Card` of `div`s |
| The pages bots published (Artifacts) | `ArtifactCard` in an `ArtifactCardGrid` (`ArtifactCardSkeleton` while it loads); the page itself through the kit's `VisualPage` (HTML) or `Markdown` | a `ProjectCard`, a `Card` of `div`s, a live preview of the page in the card |
| A bot's soul and memory as covers (Profile, the chat's panel) | `KeepsakeCard` (`clay` for the soul, `tide` for memory) in a `KeepsakeCardGrid`, `KeepsakeCardSkeleton` while they load | a gradient of your own anywhere else, a `Card` with a background image, a third tone for another page |
| Milestones on time | `MilestoneTimeline`; `MilestoneGlyph` for the mark elsewhere | a `MonthCalendar`, a hand-drawn diamond |
| The period a page reports on | `DateRangePicker` | two `DatePicker`s |
| Volume over time (tokens, cost) | `AreaChart` | `LineChart` with a fill of your own, a chart library |
| Several connected calendar accounts | `CalendarAccountList` + `CalendarAccountRow` + `CalendarAccountAdd` | a `Card` per account |
| An employee in the sidebar | `BotList` + `BotItem` (`SortableBotItem` to move it; `needsInput` when it waits on the reader) | a `SessionItem` with an avatar |
| A folded list of bots that keeps them in its heading | `BotFaces` + `BotFaceItem` in `SidebarListHead`'s `summary` (each face a link to its chat, its row's state on the corner) | avatars laid in the label by hand, or hiding the bots while folded |
| A sidebar's Pinned group above its own groups (sessions, bots) | the kit's `SidebarPinnedGroup`: the order hook's `id`, the pinned `items`, the drag kinds it `accepts`, an `emptyHint`, the rows as children | an eyebrow head, a `SortableGroup` and a drop hint put together in a feature |
| A sidebar list head that folds its list (a section's Bots) | `SidebarFoldLabel` as the `SidebarListHead`'s `label` and the list in a `SidebarFoldPanel` given the same `open`, so it closes on its height; the fold kept with `useStoredList` + `withFold` from the kit | a `button` and chevron of the feature's own, a fold mode on `SidebarListHead`, `{open ? list : null}` (it jumps) |
| Employees' group heads, and the list before the first bot | `SidebarProjectHeader tone="eyebrow"` (`marker` for the Built-in lock); `SidebarEmptyCard` | an uppercase `span`, a `Callout` in the sidebar |
| A bot's photo | `AvatarPicker` (`compact` in a popover, `wide` on Profile); `BotAvatar` to draw one | a grid of `Avatar` buttons |
| A bot's face, at any size, and what it is doing | `BotAvatar` / `BotItem` with `face` (its colour, which is its character); a `mood` makes a small one move | an `img` or `video` of a character laid by hand, a coloured `div` |
| One of the eight characters, with no bot behind it | `Mascot` (whole, moving), `MascotFace` (close up, still without a `mood`) | a file of `@oppenheimer/mascots` imported in an app |
| Which character a bot is | `BotCharacterPicker` | a grid of `BotAvatar` buttons |
| One file open beside what it is about (a bot's SOUL.md beside its chat) | `FileEditor` + `FileEditorBar` (`FileEditorState` in it) + `FileEditorToolbar` + `FileEditorPaper`, the one part that scrolls; a `FileEditorNote` over the text for what is not part of the file; `FileEditorLines` of `FileEditorLine` where each line is kept apart and has a note (its MEMORY.md) | a `Textarea variant="code"` in a pane, a hand-built header, a `Callout` in the text |
| A file edited in place on a settings page (a bot's SOUL.md, INSTRUCTIONS.md) | `Textarea variant="code"`; `PillTab mono` to switch files | a `Textarea` restyled to mono |
| Who a bot is and what it is doing, beside its chat, and the list one of its rows opens | `ActivityPanel` + `ActivityPanelHead` (`leading` for its menu) + `ActivityPanelBody` (the part that scrolls, keyed by tab) around `ActivityPanelSection` (it folds) + `ActivityPanelRow` (`onClick` or a `render`ed link; `opens` draws the chevron; `expanded` heads an `ActivityPanelUnder` with its `ActivityPanelActions`), `ActivityPanelChoice` for one thing it sets (name, a full-width `SegmentedControl`, what the choice is made of folded under it), and `ActivityPanelMore` for the way to all of it (`ActivityPanelText` for a recap); the list an `ActivityFeed` of `ActivityFeedRow`s, what came of each a compact `StatusDot` | a `Card` of `div`s, a `TranscriptDivider` per event in the chat |
| A bot's own routine | `RoutineCard` | a `RoutineItem`, a `Card` of `div`s |
| Records in a settings card (revisions, facts, connectors) and adding one | `SettingsListRow` + `SettingsAddRow`; a record that opens takes `opens`, and `SettingsListRowOpen` as its text | a `SettingsRow` per record, an `Input` and a `Button` |
| The bar over one thing's own settings | `SettingsTopBar` | a `PageHeader`, a hand-built header |
| What can be done with a message of a bot's chat (react, copy, retry) | `ChatMessageActions` around it, the buttons in `actions` | a row of `IconButton`s under it, a `MessageTrail` with no words |
| The agent chat's transcript | `ChatTranscript` with `ChatUserMessage`, `TurnHeader`, `ChatReply`, `MessageTrail` | a `Card` per message, `Prose` alone |
| The `/command` a message starts with, sent or being written | `ChatCommandText` (the `ChatCommand` mark) in the bubble, `ChatComposer`'s `command` in the field | a coloured `span`, a `ChatMention` (its padding moves the field's text) |
| What the agent did in a turn | in a bot's chat and a session's alike, a `Trace` of `TraceStep`s (thinking included), each opening to a `TraceOutput` (holding the kit's `ChatToolOutput`, or its `ChatSearchOutput` for a web search) or `TraceNote`, several folded in a `TraceGroup`, `live` while one runs (a running command's last lines under it in a `ToolCallTail`), a command in a `TraceCommand`; `TraceLive` between a bot's calls, and `AgentActivity` at the foot of a working session chat (the spinner line the terminal shows) | a `Disclosure` per call, a `CodeBlock` of the log |
| A note between turns, next steps to offer, a fenced block in a bot's reply | `ChatMarker` (a day is a `TranscriptDivider`), `ChatSuggestions` + `ChatSuggestion`, the kit's `ChatCode` in `Markdown`'s `code` slot (a `ChatCodeBlock`, or a `ChatJsonBlock` when the fence holds JSON) | a `Callout`, a row of `Button`s, a `CodeBlock` |
| JSON in the chat: a fence, a tool call's answer | `JsonTree`, through the kit's `ChatCode` and `ChatToolOutput` (its ISO times read in words) | `JSON.stringify` into a `pre`, a JSON viewer library |
| A turn's files, plan, questions, objects | `ChangedFilesCard`, `ProposedPlanCard`, `QuestionsPill`, `ContextCard` | a `Card` of `div`s, a `PullRequestRow` |
| What woke a bot or was decided while it waited (a call approved, a session finished, another bot wrote) | `TraceEvent` (`detail` for why, `action` for Open session, what another bot said folded in a `TraceNote`) | a `TranscriptDivider`, a `ChatNotice`, a `Card` per event |
| The instructions a bot proposes for itself | `ProposedFile` + `ProposedFileLine` (`ProposedFileAction` for its quiet choices, `outcome` once decided) | a `DiffView` of one file |
| A new day, a failed turn, a run notice, a floating pointer in the chat | `TranscriptDivider`, `ChatErrorBanner`, `ChatNotice`, `FloatingChip` (`round` for a bot chat's way back to the latest turn) | `Alert`, `ErrorAlert`, `Callout`, a `Separator` with a label |
| Panels on top of the chat composer, or one notice there | `ComposerStack` + `ComposerStackRow`, `ComposerTaskList`; `ComposerNotice` | a `Card` above the `Composer` |
| A blocking approval or question in the chat | `ApprovalPanel`, `QuestionPanel` with `QuestionOwnAnswer` as its `answer`; in the composer's place in a session, over the composer in a bot's chat | a `Dialog`, a `RadioGroup`, a `Textarea` under the options, a `Card` with a row of buttons |
| A form a bot asks for in its chat; a decision's rows inside another card (the Inbox's) | `FormPanel` + `FormPanelField` (its control padded `px-2.25`); `DecisionChoices` | a `Card` with `Field`s, a row of `Button`s |
| A field someone writes prose into (a prompt, notes, a comment, a document) | dictation: a host that frames its own field (`Composer`, `ChatComposer`) takes `dictation={dictationSlots(useDictation(…))}`, a plain `Textarea` sits in the kit's `DictationField`; the text goes in through `dictateInto` / `dictateIntoField`, the `voice` is the product package's `useVoiceDictation()`, one per screen | a recorder of the feature's own, a mic `IconButton`, `getUserMedia` in a feature, an append written by hand |
| The context meter, the `/` and `@` menus | `ComposerContextMeter`, `ComposerMenu` | a `Command`, a `Progress` |
| The chat's header, open things (a session's or a bot's tab over Sessions, a side pane's), find, jumping between a long chat's messages, an empty thread | `ChatHeader`, `ChatTabStrip` + `ChatTab`, `ThreadFindBar`, `ChatNavigator` + `ChatNavigatorPreview` (marks in the margin; an agent's chat takes the kit's `ChatMessagesNavigator` + `ChatMessagePreview`, which place it and do the jump), `ChatEmptyState` (`align="center"` for a new bot) | a tab strip of your own |
| A bot's chat, which has no bar: its face centred over the messages, a round button in each corner | `ChatFloatingHead` around a `ChatFace` (`ChatFaceSkeleton` while it loads), its corners `IconButton variant="floating"` (the sidebar's is the kit's `SidebarToggle`); the scroller under it takes `fade-under-head` and a `scroll-pt` | a `PageBar` with a face in it, a `div` with `absolute` buttons |
| What an empty pane offers to open (the session's side pane) | `Launcher` + `LauncherItem` (`detail` on the right, `busy` while it opens), `LauncherHeading` over a group offered only sometimes | `ChipSelectItem` rows in an `EmptyState`, a column of buttons of your own |
