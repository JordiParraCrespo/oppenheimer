# @oppenheimer/mcp

## 0.2.0

### Minor Changes

- e4aeb91: The automations, a bot's routines, the watched repositories and the review
  sessions are read past their caps. `GET /v1/automations` and `GET
/v1/routines` answer one page with its total, each status pill's count and
  the facets, filtered by status, trigger and a search (`q`) in SQL; `GET
/v1/bots/:id/routines` answers a page, and with `order=next` the routines
  that run next; `GET /v1/pulls/repositories` takes `watching` and `q` and
  answers a page by name; the review-sessions figures count every review of
  the period, and their `complete` flag goes. The Automations and Bot routines
  tabs page in the address and draw the API's counts; the sidebar, a bot's
  Routines tab, Settings → Watched repositories and the phone's list read a
  page at a time with Load more; the Runs tab's Automation facet and Watch
  repositories search the API and say how many more there are; the Calendar
  walks every scheduled automation and says when it could not. `opp
automations list` reads every page and takes `--status` and `--search`; the
  MCP server's `list_automations` takes `page`, `limit`, `status` and
  `search` and answers the page.
- 1df2b19: Long pastes in a bot's chat, the way Claude Code and Codex hold them.

  - `@oppenheimer/web`: the bot composer holds a paste over 1,000 characters or
    10 lines as one label, `[Pasted text #1 +1000 lines]`, and sends the pasted
    text in its place; Backspace or Delete takes a label out whole. A message
    longer than a bot takes keeps send off and says so. A long message you sent
    is folded in the chat to its first twelve lines, with Show all.
  - `@oppenheimer/shared`: `BOT_MESSAGE_MAX` is 80,000 characters (was 16,000),
    room for a pasted log of a thousand lines or more, and never larger than the
    history a turn re-sends.
  - `@oppenheimer/api`: the JSON body limit is 512 KB (was Express's 100 KB), so a
    message at that length reaches the API.
  - `@oppenheimer/backend-core`: `SanitizePipe` strips tags with a linear scan;
    its regex took quadratic time on a body of unclosed `<`.
  - `@oppenheimer/mcp`: `ask_bot` takes the same longer message.
  - `@oppenheimer/translations`: `bots.chat.pasted`, `bots.chat.fold`,
    `bots.chat.tooLong`.

- 1b983b5: A stopped session comes back without anyone opening it: bots get `restart_session` (a stopped session on a host only; `send_to_session` on a stopped one is refused with the way back), `opp sessions restart <id>` and the MCP server's `restart_session` call the API's restart.
- 55074ef: Every list that answered a bare array of any length is also served a page at a
  time, at the same path with `/page`: approvals, notices, Inbox marks, a bot's
  memory, Slack apps, calendar events, sessions, invitations, organizations,
  workspaces, API tokens, flag segments, roles, GitHub tokens and installations,
  hosts and pairing tokens walk by `limit` and `cursor`; the repositories a
  person's GitHub tokens or a cloud vendor reach page by `page` and `limit`. Each
  says its `total`, in one order with no ties, and past the 50, 100 or 1,000 rows
  the array stops at. The arrays answer as before. The console, the phone and
  `opp` read the pages, so nothing past an old cut is missing from them, and the
  MCP server's `list_hosts` pages when it is given `limit` or `cursor`.
- 291469b: Hidden sessions: a session can be kept out of the console's sidebar and
  shown again, and it runs the same either way.

  - `@oppenheimer/api`: a `session.visibility_set` log entry folded into
    `work_session.hidden` (migration `AddSessionHidden`).
    `PUT /sessions/{id}/visibility` hides or shows a session. `POST /sessions`
    and `POST /sessions/cloud` take `hidden`, and the session response carries
    it. The bots' `start_session` and `start_cloud_session` take `hidden`.
  - `@oppenheimer/shared`: `createSessionSchema` and `startCloudSessionSchema`
    gain `hidden`; `setSessionVisibilitySchema`; `sessionLaunchBody` takes
    `hidden`.
  - `@oppenheimer/frontend-consumer`: `SessionEntity.hidden`,
    `sessions.setHidden` and `useSetSessionHidden`.
  - `@oppenheimer/frontend-web`: `useStoredBoolean`, a boolean kept on this device; Pinned only and Show hidden sessions read through it.
  - `@oppenheimer/web`: Hide / Show in a session row's menu. The filter menu
    gains Show hidden sessions, with a count. While it is on, hidden sessions
    are listed marked Hidden.
  - `@oppenheimer/cli`: `opp sessions run --hidden`, `opp sessions hide <id>`,
    `opp sessions show <id>`.
  - `@oppenheimer/mcp`: `start_session` takes `hidden`; `set_session_visibility`.
  - `@oppenheimer/translations`: `sessions.sidebar.hide`, `show`, `hidden`;
    `sessions.filters.showHidden`; the toasts `sessionHidden` and `sessionShown`.

- f308cb9: The projects, milestones, bots and bot groups, and an installation's
  repositories and branches are paged and searched on the API. `GET /projects`
  and `GET /milestones` answer a keyset page with `q`, `GET /milestones/:id`
  reads one, `GET /bots` and `GET /bot-groups` answer a numbered page with `q`,
  and `GET /installations/:id/repositories` (with `ids`) and `…/branches` answer
  a page the API cuts from GitHub's listing. Each answers `{ data, meta }` where
  it answered an array. The console's pickers search the API as the reader
  types, say how many more match and when a read failed, and show a picked item
  off the page by its id; the sidebars walk a bounded number of pages and say
  when they stopped short. `opp projects list` and `opp bots list` take
  `--search`; the MCP server's `list_projects` and `list_bots` and the bots'
  `list_projects` and `list_bots` take a query and a limit.
- 4e2dd1d: No reader holds the whole task list. `GET /v1/tasks` answers one page in
  board order, `{ data, meta: { total, limit, nextCursor } }` (50 unless asked,
  200 at most), by a keyset cursor on `(status, rank)` that refuses one it did
  not issue, and narrows in SQL by `projectId`, `milestoneId`, `sessionId`,
  `dueFrom`/`dueTo`, `status` (a comma list), `blocked`, `awaitingTriage` and a
  To do day (`todoDay`, `today`, `timeZone`), served by two new partial indexes.
  `GET /v1/plan/breakdown` counts the tasks in all and per project and
  milestone. The console's filter counts and milestones timeline read the
  breakdown; To do, its counts and Add tasks read the day; the Calendar its
  window; the Inbox the tasks awaiting triage; a project's page its blocked and
  in-progress tasks; the task dialog and Start session the one task. A walk
  stops at 2,000 tasks, and a page that fails or that bound is said above what
  was read (`TASKS_CLIENT_013`); the Calendar now says when its tasks failed to
  load instead of drawing none. The phone's board reads its columns a page at a
  time with Load more, its task screen the one task. `opp tasks list` walks the
  pages and says when it stopped short; `list_tasks` takes `status`, `cursor`
  and `limit`.
- a3a780b: `opp` and the MCP server: people, scripts and agents on other hosts drive
  Oppenheimer over the API.

  - `@oppenheimer/cli`: new. `opp hosts`, `projects`, `sessions
list|get|run|send|wait|stop|close`, `automations
list|create|run|pause|resume|delete`, `bots list|chat`, `tasks
list|add|move`, `tokens` and `mcp install|status`, on a scoped API token
    that `opp login` pins to the caller's workspace. Built from the Flama
    boilerplate's `cli` plugin.
  - `@oppenheimer/mcp`: new. The same verbs as MCP tools over stdio and
    Streamable HTTP, offered only when the credential's scopes cover them.
    Built from the Flama boilerplate's `mcp` plugin; a blank variable in the
    environment now reads as unset.
  - `@oppenheimer/http-client`: new. The transport both clients call the API
    through (`HttpClient`, `HttpTransportError`) and `readProblem`, which reads
    a failed answer's problem document once for both.
  - `@oppenheimer/api`: `POST /v1/sessions/{id}/prompt` types a follow-up
    prompt into a session's agent for a person's credential (`sessions:write`),
    the command the bots already use, logged as `{ kind: 'person', userId }`,
    and answers `{ seq, session }`: where the prompt landed in the log.
  - `@oppenheimer/shared`: `sendSessionPromptSchema`, and in
    `@oppenheimer/shared/sessions` what both clients launch and wait with:
    `sessionLaunchBody`, `pickProjectCheckout`, `isSessionSettled`,
    `agentTookWorkAfter` and `isWorkSettled`.
  - `@oppenheimer/api-client`: `sendSessionPrompt` and
    `SentSessionPromptResponseDto`.

- 9871b11: Plan's board drops the Later column and gains In review, between In
  progress and Done: `TASK_STATUSES` is `todo`, `doing`, `review`, `done`.
  A migration moves every task in Later to the end of To do, in its order,
  and bumps its version. Attaching a session still moves a task in To do to
  In progress. The CLI's and MCP server's status choices, the bots' plan
  tools and `tasks.columns` follow.
- bf71f50: Plan's tasks have a priority: Urgent, High, Medium or Low, or none (the default). The task dialog has a Priority row, a card shows it with Linear's icons in a colour per level (Urgent a red "!" square, High orange, Medium blue, Low grey), and TODO's Add tasks lists urgent work first. Priority never reorders a column. Bots, `opp tasks add --priority` and the MCP `create_task` can set it.
- 1f7f57b: Sessions: read a session's conversation, and message coding agents both ways.

  - `GET /v1/sessions/{id}/transcript` (`sessions:read`) reads what a session's
    agent said and did, a page at a time off its host over the new
    `transcript.read` / `transcript.page` link messages, with an opaque cursor,
    secrets redacted, and a `status` (`complete`, `partial`, `unsupported`,
    `unavailable`) and `reason` on every page. A cloud session's conversation
    is `unsupported` with its vendor's link. Bots get `read_session_transcript`,
    MCP a tool of the same name, and `opp` `sessions transcript`.
  - A Cursor cloud session takes a follow-up prompt (`send_to_session`,
    `POST /v1/sessions/{id}/prompt`) as a new run of its agent, on its
    launcher's key, only once its last run ended (`CLOUD_AGENTS_012` while
    Cursor says it is busy, `SESSIONS_050` for anyone but the launcher).
  - An agent's `runner sessions notify` wakes every bot that follows its
    session, once per notice, the words fenced as the agent's.

- ec55a80: A session's whole conversation can be read: the transcript reads from its first turn with `from=start` (`read_session_transcript` for bots and MCP, `opp sessions transcript --from-start`), every page says with `hasEarlier` whether turns came before it, and `opp sessions transcript --all` reads it from the first turn to the last.

### Patch Changes

- 4d7fcfc: A bot's revisions, cards and follow-ups page on the API: `GET /v1/bots/:id/documents/:name/revisions`, `GET /v1/bots/:id/approvals` and `GET /v1/bots/:id/follow-ups` answer `{ data, meta: { limit, nextCursor } }`, newest first by a keyset cursor, so the rows past the old caps (100 revisions, 50 cards, 50 follow-ups) can be reached. The follow-ups take a `status` filter and say how many are in it (`meta.total`). Settings → Instructions loads older revisions on demand, the activity panel's Watching reads the three newest active follow-ups and how many more, and `opp` and the MCP server read the cards' page.
- bb8df3a: The whole repository validates with one Zod 4, and the API's DTOs with
  nestjs-zod 5, unpatched. What a request may hold is unchanged but for this: a
  text's limits count characters rather than UTF-16 units, so an emoji is one,
  and a whole number past 2^53 − 1 is refused. The English `reason` of an
  `invalidParams` entry reads as Zod 4 words it. The OpenAPI document now carries
  the limits, patterns and defaults of every query parameter, and names a few
  it left out.
- 434eb38: The sessions sidebar keeps the live set whole and pages and searches the deleted sessions on the API. `GET /v1/sessions` takes `q`, matched against the session's name, its project's name and its checkouts' repositories, case-insensitive with `%`, `_` and `\` literal (a NUL is dropped, 200 characters at most). The console's new `useClosedSessions` reads `resolved=true` 25 at a time by cursor, with the API's total from the first page, and keeps the previous answer while a search is on its way; the sidebar draws it as a folded Deleted section below the projects, with Load more, Try again on a failed read or search, and the search's matches. `opp sessions list` and `list_sessions` ask for open sessions with `resolved=false`, which keeps the starting and failed ones `state=open` left out.
- 096c574: `Time`, `Duration` and `Clock` are also exported from
  `@oppenheimer/shared/time`, with no dependency, so the clients use them too;
  `@oppenheimer/backend-core` re-exports the same classes. Elapsed windows,
  deadlines, lifetimes and cutoffs are computed with them. A host's signed
  assertion whose `exp` or `iat` is past the range of a date is now refused
  (`HOSTS_005`) instead of passing the freshness check.
- Updated dependencies [414bd14]
- Updated dependencies [1c78fe2]
- Updated dependencies [5fb9f31]
- Updated dependencies [6bc01b2]
- Updated dependencies [9f58718]
- Updated dependencies [1fb0482]
- Updated dependencies [a735700]
- Updated dependencies [53b5ffe]
- Updated dependencies [c07acf4]
- Updated dependencies [b295c27]
- Updated dependencies [8d6958c]
- Updated dependencies [bfb4d0d]
- Updated dependencies [8a61e25]
- Updated dependencies [d26797d]
- Updated dependencies [58a78a4]
- Updated dependencies [53c25da]
- Updated dependencies [de6ee5d]
- Updated dependencies [891e03b]
- Updated dependencies [cb47283]
- Updated dependencies [404b018]
- Updated dependencies [00d1b78]
- Updated dependencies [61baeca]
- Updated dependencies [f2db654]
- Updated dependencies [fa75eb8]
- Updated dependencies [a602949]
- Updated dependencies [7daf5b3]
- Updated dependencies [e265d10]
- Updated dependencies [0df0362]
- Updated dependencies [766277c]
- Updated dependencies [a357700]
- Updated dependencies [4158d80]
- Updated dependencies [9cfd33b]
- Updated dependencies [a5ab145]
- Updated dependencies [24f0894]
- Updated dependencies [fd6277d]
- Updated dependencies [b86a73d]
- Updated dependencies [27932b3]
- Updated dependencies [4893e54]
- Updated dependencies [db4efe1]
- Updated dependencies [164e75c]
- Updated dependencies [0594e44]
- Updated dependencies [e4aeb91]
- Updated dependencies [7b0e91d]
- Updated dependencies [1d57cbf]
- Updated dependencies [43193e4]
- Updated dependencies [6548ae9]
- Updated dependencies [a2d35a8]
- Updated dependencies [dfd07de]
- Updated dependencies [e75f5fd]
- Updated dependencies [bb76bed]
- Updated dependencies [1df2b19]
- Updated dependencies [2df8f16]
- Updated dependencies [172b7ab]
- Updated dependencies [db21b92]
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
- Updated dependencies [b283349]
- Updated dependencies [cfa236a]
- Updated dependencies [434deea]
- Updated dependencies [0d83e40]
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
- Updated dependencies [6af341b]
- Updated dependencies [8278d9c]
- Updated dependencies [73ebf15]
- Updated dependencies [ad1c673]
- Updated dependencies [fcb29f7]
- Updated dependencies [d1262be]
- Updated dependencies [0f9c3ca]
- Updated dependencies [5394ae9]
- Updated dependencies [2fcdc50]
- Updated dependencies [2128771]
- Updated dependencies [e72f2cd]
- Updated dependencies [f93ffbe]
- Updated dependencies [8b529a9]
- Updated dependencies [c11f8a3]
- Updated dependencies [8baff58]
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
- Updated dependencies [6eb8d65]
- Updated dependencies [deed6ec]
- Updated dependencies [b05c825]
- Updated dependencies [f6e53ad]
- Updated dependencies [bc588d1]
- Updated dependencies [3666563]
- Updated dependencies [defa0ce]
- Updated dependencies [468e614]
- Updated dependencies [55074ef]
- Updated dependencies [aff2cca]
- Updated dependencies [281c31e]
- Updated dependencies [d8b6b7a]
- Updated dependencies [17e4cd5]
- Updated dependencies [d68e9c4]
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
- Updated dependencies [291469b]
- Updated dependencies [fda123f]
- Updated dependencies [a74c86a]
- Updated dependencies [fcd2202]
- Updated dependencies [966de10]
- Updated dependencies [48da240]
- Updated dependencies [1484bc6]
- Updated dependencies [60fe272]
- Updated dependencies [25088d1]
- Updated dependencies [aac0c9c]
- Updated dependencies [7c0a70c]
- Updated dependencies [c63402e]
- Updated dependencies [f308cb9]
- Updated dependencies [1704898]
- Updated dependencies [18eda7f]
- Updated dependencies [008609b]
- Updated dependencies [d2644b5]
- Updated dependencies [4e2dd1d]
- Updated dependencies [cafbb53]
- Updated dependencies [f3346cb]
- Updated dependencies [0bfb90c]
- Updated dependencies [5ecd83f]
- Updated dependencies [5c1c275]
- Updated dependencies [bb8df3a]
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
- Updated dependencies [749cf21]
- Updated dependencies [da6226c]
- Updated dependencies [3b5d381]
- Updated dependencies [2895d4f]
- Updated dependencies [9871b11]
- Updated dependencies [bf71f50]
- Updated dependencies [250c8d6]
- Updated dependencies [a80436f]
- Updated dependencies [fddc4ed]
- Updated dependencies [d4606c6]
- Updated dependencies [0b173cc]
- Updated dependencies [cad5a92]
- Updated dependencies [0a0c8a4]
- Updated dependencies [1dbae54]
- Updated dependencies [6917f62]
- Updated dependencies [6168d0e]
- Updated dependencies [71d4e51]
- Updated dependencies [dee294e]
- Updated dependencies [8b772b8]
- Updated dependencies [30766fc]
- Updated dependencies [e7c1083]
- Updated dependencies [d69ddc4]
- Updated dependencies [e511fb2]
- Updated dependencies [2c0fbb5]
- Updated dependencies [ea93480]
- Updated dependencies [c461e78]
- Updated dependencies [45d642b]
- Updated dependencies [fe61b51]
- Updated dependencies [341cafa]
- Updated dependencies [1f7f57b]
- Updated dependencies [ac71ace]
- Updated dependencies [434eb38]
- Updated dependencies [04b0f76]
- Updated dependencies [b5a9490]
- Updated dependencies [1f8e6a7]
- Updated dependencies [61a94c0]
- Updated dependencies [d7c0289]
- Updated dependencies [c131412]
- Updated dependencies [92664dc]
- Updated dependencies [d2df32e]
- Updated dependencies [55f82ea]
- Updated dependencies [75d050f]
- Updated dependencies [514fce1]
- Updated dependencies [15fa91e]
- Updated dependencies [f8eda6e]
- Updated dependencies [db4ae58]
- Updated dependencies [13374f0]
- Updated dependencies [a68c88c]
- Updated dependencies [8eeb663]
- Updated dependencies [68c0bc4]
- Updated dependencies [113edcb]
- Updated dependencies [f295579]
- Updated dependencies [096c574]
- Updated dependencies [a69aa94]
- Updated dependencies [ec55a80]
- Updated dependencies [938b0de]
- Updated dependencies [cdbc3fc]
- Updated dependencies [2d187ed]
- Updated dependencies [f7fd8bc]
- Updated dependencies [8da03fc]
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
- Updated dependencies [3452269]
- Updated dependencies [ae0d61d]
- Updated dependencies [718613c]
- Updated dependencies [3029900]
- Updated dependencies [8cbfa3c]
  - @oppenheimer/shared@0.4.0
  - @oppenheimer/http-client@0.2.0
  - @oppenheimer/env@0.2.0
