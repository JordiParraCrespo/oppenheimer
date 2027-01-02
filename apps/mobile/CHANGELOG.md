# @oppenheimer/mobile

## 0.2.0

### Minor Changes

- 276f5f1: Bring back the Expo app for 0.5 as a shell drawn from the version-1 export's
  `Mobile.dc.html`, in native Liquid Glass on iOS 26.

  - `@oppenheimer/mobile`: the welcome screen (the portrait, Google, GitHub or
    email), email sign-in, password reset, and the console rail's five sections
    in its order (Sessions, Plan, Employees, Automations, Pull requests) in the
    system's tab bar, each saying it is coming; Account, a sheet from the
    avatar on every tab, shows who is signed in, light or dark, the language, and signs
    out. The whole auth flow: Create account (email or a provider), the
    workspace step (name and address, checked as typed) and Ready, with Terms
    and Privacy on Welcome opening the console's pages.
  - `@oppenheimer/frontend-mobile`: `AuthLayout` is the export's frame (large
    title under the native header, a footer); `BrandLogo`, `BrandGlyph` and
    `ThemeToggle` are gone; `TabScreen` and `TabPlaceholder` (the tab
    bar is expo-router's `NativeTabs`); `LanguageSwitcher` is a native select;
    the reset form checks the two passwords match in its schema, as the web
    does, and the live password checklist is gone; RevenueCat, Sentry,
    PostHog and remote config are dropped; i18n reads the `index.json`
    catalogs; tokens follow the console's palette.
  - `@oppenheimer/design-system-mobile`: `Glass` (Apple's `UIGlassEffect` on
    iOS 26, the system blur elsewhere); `Select` is now the platform's menu
    picker over `@expo/ui`, replacing the drawn rn-primitives select;
    `useDebouncedValue`; `Text` gains the export's
    `largeTitle`, `body`, `subhead`, `caption` and `overline` variants and a
    `tone` (`success` among them); `MobileRoot` runs on the npm `@gorhom` packages.
  - `@oppenheimer/translations`: `auth.login` gains `continueWithEmail`,
    `emailTitle` and `emailDescription`; `auth.register.phoneDescription`;
    `onboarding.flow.ready.onComputer` and `open`;
    `auth.forgotPassword.notReceived`, `common.error`, and `nav.account`,
    `nav.pullRequestsShort`; `common.comingToMobile`.
  - `@oppenheimer/api`: when `MOBILE_SCHEME` is set (opt-in, no default),
    Better Auth trusts `${MOBILE_SCHEME}://` and loads the Expo plugin, so the
    app's sign-in and reset links come back to it; a deployment that does not
    set it trusts no app scheme.

- be38e84: The phone's Automations tab, as `Mobile.dc.html` draws it.

  - `@oppenheimer/mobile`:
    - **The list:** every automation on one card, with its trigger in words, how its last run went, and the system's switch that pauses it.
    - **An automation's page:** Active and its next run (or why it is paused), the trigger, the instructions, where it runs, and its recent runs. Run now sits in glass at the foot. The system's ··· menu has Run now, Pause or Resume, Duplicate, and Delete behind the system's alert.
  - `@oppenheimer/frontend-consumer`: an automation's words move here, beside the automations module, so both apps say them the same way: its trigger (`triggerListText`, `scheduleText`, `daysText`, `eventLabel`, …, from the web kit) and its status (`runState`, `nextRunText`, `nextInstantText`, `pausedReasonText`, `automationAgentText`, from the console's automations feature).
  - `@oppenheimer/frontend-core`: the date helpers that wording rests on (`dateFormatter`, `viewerTimeZone`, `wallClock`, `weekdayDate`, `clock`, `dayOffset`) move down from the web kit, as product-free `Intl` formatting.
  - `@oppenheimer/frontend-web`: re-exports the date helpers the console reads from the kernel; the trigger wording is no longer the kit's.
  - `@oppenheimer/web`: imports the trigger and status wording from the product package, and `clock` and `dayOffset` from the kit rather than the automations feature's own `lib/time.ts`. Nothing the console shows changes.
  - `@oppenheimer/translations`: `automations.mobile.*`; `common.comingToMobile.automations` is gone.

- 4a4d80f: Native builds are kept by fingerprint and reused by every checkout whose native side matches, so a new worktree installs an existing dev client instead of compiling it again; ccache is on for iOS.
- 00bcee3: The phone's Plan tab: your tasks, as the console's board lays them out.

  - `@oppenheimer/mobile`:
    - **The tab:** the four columns in order on one list. Done keeps the past week, and the rest is a tap away. The project is picked in the system's picker, the counts sit under the title, and Add task is at the foot of Not started. Each row has its done check, where it is filed, its due date, and its session line, which opens the session.
    - **A task's page:** its notes, its column (the system's picker), project, milestone, due date, and its sessions. Delete sits behind the system's alert.
  - `@oppenheimer/frontend-consumer`: these move here from the console's tasks feature, so both apps read and word a board the same way:
    - the board's columns and counts (`boardColumnsOf`, `boardCounts`, `columnOf`, `doneCutoffOf`, `filingOf`, …);
    - a task's card in words (`cardView`, `dueDayLabel`, `TaskDueTone`);
    - its session line (`sessionLineOf`, `taskSessionsOf`, `sessionStateOf`, `mostUrgent`).
  - `@oppenheimer/frontend-core`: `todayIn`, `daysBetween` and `nearDay`, calendar-day arithmetic in no timezone, move down from the web kit.
  - `@oppenheimer/frontend-web`: re-exports `todayIn`; `daysBetween` and `nearDay` are no longer the kit's.
  - `@oppenheimer/web`: imports the board, card and session-line helpers from the product package. Nothing the console shows changes.
  - `@oppenheimer/translations`: `tasks.mobile.*`; `common.comingToMobile.plan` is gone.

- fdefa41: A session opens on the phone, and the Employees tab lists your bots, each opening its chat (`Mobile.dc.html`).

  - `@oppenheimer/mobile`:
    - **A session:** its name and state in the navigation bar with a ··· menu (Share link; Delete session behind the system's alert). The system's segmented Terminal / Chat switch over the session's stream. A glass dock with what the agent waits on (answered through the API), the keys a phone keyboard lacks, and a reply line. The terminal is drawn natively from `@xterm/headless`. One not live says what can be done: Retry, Restart, or open its cloud run.
    - **Employees:** search, each group with its bots, a row per bot opening its chat. The chat streams as the console's does; the dock carries the approval (with the decisions the API offers) or question the bot waits on, and the message field.
  - `@oppenheimer/frontend-mobile`: `ListGroup`, the grouped card both lists draw. `crypto.randomUUID` and `getRandomValues` come from `expo-crypto` where Hermes has none.
  - `@oppenheimer/frontend-consumer`: `botGroupSections` and `approvalDecisionLooks` move here from the console, so both apps group bots and offer approvals the same way. A bot's stream dials through the platform's event source when one is bound.
  - `@oppenheimer/design-system-mobile`: the eight bot avatar colours.
  - `@oppenheimer/web`: imports those two from the product package; nothing the console shows changes.
  - `@oppenheimer/translations`: `sessions.mobile.*` and `bots.mobile.*`.

- 2d90527: The phone's Sessions tab lists your sessions, as `Mobile.dc.html` draws them.

  - `@oppenheimer/mobile`: search, the All / Needs input / Running / Failed
    chips with their counts, then the sessions waiting on you (what each asks
    under its name), then the rest by project; each row the agent, its state's
    dot, where it runs and its age.
  - `@oppenheimer/frontend-consumer`: `groupByProject`, `matchesQuery` and
    `stateWordFor` move here from the console's sessions feature, so both apps
    group, search and word a session the same way.
  - `@oppenheimer/web`: imports those three from the product package; nothing
    the console shows changes.
  - `@oppenheimer/frontend-mobile`: `formatAge`, the console's compact ages.
  - `@oppenheimer/design-system-mobile`: `useNow`.
  - `@oppenheimer/translations`: `sessions.sidebar.noSessionsPhone`;
    `common.comingToMobile.sessions` is gone.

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
- ea1c999: The phone's tab bar holds four: Inbox, Plan, Sessions and Employees in the console (Pull requests, Automations and Artifacts move to a menu at the head of the sidebar, a drawer on a phone that pushes the page aside, with the avatar and New session at its foot), and Plan, Sessions and Employees in the mobile app (Automations and Pull requests move to a left menu drawer, opened from a button on every tab, with the avatar at its foot).
- cad5a92: The console's Pull requests section is removed: the rail item, the queue, the review deck, the pull request page and its brief, the For review list and the bots placed there, and the phone's Pull requests screen. Analytics → GitHub and Settings → Watched repositories stay, and so do the Inbox's PR cards, which now open on GitHub. Review sessions bots start are listed in Sessions.

  - `@oppenheimer/shared`: `BOT_SECTIONS` no longer has `pulls`; a migration removes it from every bot.
  - `@oppenheimer/api`: the endpoints only the removed pages called are gone (a pull request, its files, comments, activity and brief, submitting a review, adding a comment, starting and listing review sessions). Saving the utility model needs `bots:write` and `sessions:read`; it writes session titles only.
  - `@oppenheimer/design-system-web`: `DiffFileTree`, `MergePath`, `PullRequestHeader`, `PullRequestTable` and its rows, `ReviewDecision` and `SubmitReviewButton` are removed; `DiffView` draws a unified patch only.
  - `@oppenheimer/frontend-web`: `PaneBar` is no longer exported.
  - `@oppenheimer/frontend-mobile`: `TabPlaceholder` is removed.

- 530d123: Several accounts can be signed in on the phone, as in Gmail's app. Each keeps
  its own session cookie in the secure store and one is active for the whole
  app, the kernel's account; Account lists them to switch between, adds
  another, and signs one or all of them out, each with its own cookie. A
  platform can now hand the kernel its own source of the device's accounts
  (`deviceAccounts` in `OppenheimerApp.create`), as the phone does.

### Patch Changes

- c06ac9f: A message you send to Claude Code while it works is in the session's chat, with its images, where the agent took it. Before, only the terminal showed it, and the chat had the answer with nothing above it. A host shows these messages once its runner updates.
- 61baeca: A session's chat shows the recap Claude Code leaves when you have been away, and what a command it answered itself (`/recap`, `/cost`) printed. A turn that had ended no longer reads as still working after the session is opened again with a background task unfinished, and the time nobody worked stays out of its clock, on the phone too. Beside the time a turn ended stands its day in the console, when that was not today.
- 7daf5b3: A message sent to an Antigravity session reaches agy again. agy reads an Enter
  that comes within 10 ms of typed keys as a newline inside a paste, and the
  relay and the network could hand a message's words and its Enter over
  together, so the message sat in agy's prompt unsent. Every message to agy now
  goes as a bracketed paste, a single line too: from the console's chat, the
  phone's, and a prompt or wake the API types (`opp`, MCP, bots), as the runner
  already did (`input.bracketed` in the agent catalog, read through
  `bracketedOf`). A paste's end inside a message is dropped, so the paste ends
  where the words do. The phone's chat also empties ZCode's prompt first now, as
  the console's does.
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
- ee06c2c: Credentials that outlive a session now need a verified email, and a password
  reset takes back API tokens, OAuth grants and browser sessions.

  - `@oppenheimer/api`: minting an API token, approving or exchanging an OAuth
    (MCP) grant, minting a host pairing token and issuing a routine's webhook
    URL are refused with `TOKEN_010` until the account's email is verified, on a
    deployment that delivers email (`email_delivery`: SMTP or Resend; without it
    no address can be verified, so the rule does not apply), and
    the token endpoint refuses a `code` or `refresh_token` that is not a string.
    A password reset ("Forgot password") takes back, in its own transaction, the
    API tokens and OAuth grants issued before it: it sets the account's
    credential cutoff (a migration adds `credential_cutoff` and
    `api_token."issuedAt"`), from which every API token or OAuth grant whose
    chain began earlier, including a token minted by one, is refused; it deletes
    the account's OAuth grants, consents and unexchanged authorization codes; and
    the tokens are then marked revoked. Browser sessions are signed out as
    before. Paired hosts and routine webhook URLs record whether the owner's
    email was verified when they were issued (a migration adds
    `"issuedVerified"` to `host_pairing_token`, `host` and
    `automation_webhook`, backfilled from the owner's address as it is now);
    a reset unpairs the hosts, revokes the unspent pairing tokens and revokes
    the webhook URLs issued unverified, which only a deployment without email
    delivery issues, and keeps the rest. `POST
/v1/admin/users/{id}/set-password` now takes back what a reset does, and
    signs the account's sessions out; when it cannot, it answers `ADMIN_008`
    and is retried. A reset does not take back an OAuth exchange already past
    the grant gate at the instant of the reset (a window of milliseconds). If that transaction fails, the reset answers an error
    rather than success (the new password is already stored; resetting again
    from a new link completes it). Better Auth's
    rate limit keys on the client address `TRUST_PROXY` trusts (the socket's at
    `0`), never on `X-Forwarded-For` as sent. Social-login provider tokens are
    stored encrypted. A migration renames `oauthApplication."redirectURLs"` to
    the `redirectUrls` Better Auth writes, which had broken MCP client
    registration.
  - `@oppenheimer/cli`: `opp login` on an unverified account says to verify the
    email first instead of pointing at a missing permission.
  - `@oppenheimer/translations`: the message for `TOKEN_010`, and the copy of
    the console's Resend verification email action.
  - `@oppenheimer/frontend-core`: `useSendVerificationEmail` and
    `IAuthClient.sendVerificationEmail`, a new verification link to the
    signed-in account's own address.
  - `@oppenheimer/frontend-web`: `ErrorAlert` draws `TOKEN_010` with a Resend
    verification email action that says where the link went, or that it could
    not be sent (Add host, onboarding's host step, a routine's webhook URL, the
    MCP consent screen).
  - `@oppenheimer/web`, `@oppenheimer/mobile`: their auth clients send the link
    through Better Auth's `send-verification-email`.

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
- ddacad2: Material 3 Expressive on Android. `MobileRoot` takes the brand `accent` and seeds every native control with it. New `SearchField` (Material's docked search bar on Android), `LoadingIndicator` (Expressive's wavy circular indicator; the system spinner on iOS) and `HeroAction` (an extended FAB on Android, a Liquid Glass pill on iOS). The Sessions and Employees searches, every spinner and an automation's Run now use them. `@oppenheimer/frontend-mobile` adds `TAB_BAR` and `withAlpha`, and the Android tab bar is icons only, ink and grey on the screen's background, in the app's scheme.
- 74fa02e: Every control the platform has is the platform's: `Switch` and `Checkbox` are `@expo/ui` (SwiftUI on iOS, Material 3 on Android), `SegmentedControl` is new, and the JavaScript look-alikes (dialogs, popovers, dropdown and context menus, tabs, toggle and radio groups, the @gorhom bottom sheet) are removed. An automation's pause switch is Material 3's on Android.
- 25e143a: The phone follows the workspace's change feed, so the Sessions tab moves when an agent starts waiting on you or a session starts from the computer.

  - `@oppenheimer/frontend-core`: `OppenheimerApp.create` takes an `eventSource` factory (`EventSourceFactory`) for a platform without the browser's `EventSource`; unset, nothing changes.
  - `@oppenheimer/frontend-consumer`: the workspace stream dials through that factory when one is bound.
  - `@oppenheimer/frontend-mobile`: `createEventSourceFactory(headers)`, Server-Sent Events over `react-native-sse` carrying the session cookie; a refusal stays closed, a drop redials.
  - `@oppenheimer/mobile`: the workspace gate holds the feed open for every tab.

- 5567326: The packages and the phone app choose between more than two cases with a named
  function or a record, not with a ternary inside another. Nothing changes on
  screen.
- f3346cb: Five rules that had several copies are written once: whether a workspace address is free, what a new password needs, the effort steps, what is hidden from a sidebar, and when a key press is a letter in a field. Nothing changes on screen.
- 0361791: A session's dot follows one rule on the phone and in the console, and always agrees with the word beside it. On the phone, a session ready for review is green, where it was grey, one whose host refused to delete it is red even while it waits on you, and a failed one being deleted is grey. In the console's header, a stopped session is grey.
- bb8df3a: The whole repository validates with one Zod 4, and the API's DTOs with
  nestjs-zod 5, unpatched. What a request may hold is unchanged but for this: a
  text's limits count characters rather than UTF-16 units, so an emoji is one,
  and a whole number past 2^53 − 1 is refused. The English `reason` of an
  `invalidParams` entry reads as Zod 4 words it. The OpenAPI document now carries
  the limits, patterns and defaults of every query parameter, and names a few
  it left out.
- 35a30bb: Scrolling up a session's chat on the phone loads its earlier turns. A chat
  arrives as its last turns, and the phone never asked for the ones before them,
  so a long conversation seemed to begin there.
- 096c574: `Time`, `Duration` and `Clock` are also exported from
  `@oppenheimer/shared/time`, with no dependency, so the clients use them too;
  `@oppenheimer/backend-core` re-exports the same classes. Elapsed windows,
  deadlines, lifetimes and cutoffs are computed with them. A host's signed
  assertion whose `exp` or `iat` is past the range of a date is now refused
  (`HOSTS_005`) instead of passing the freshness check.
- Updated dependencies [83ef7f6]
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
- Updated dependencies [3fa9fa1]
- Updated dependencies [53b5ffe]
- Updated dependencies [c07acf4]
- Updated dependencies [b295c27]
- Updated dependencies [8d6958c]
- Updated dependencies [9b51930]
- Updated dependencies [bfb4d0d]
- Updated dependencies [01e7291]
- Updated dependencies [8a61e25]
- Updated dependencies [d26797d]
- Updated dependencies [8f14f78]
- Updated dependencies [58a78a4]
- Updated dependencies [53c25da]
- Updated dependencies [c06ac9f]
- Updated dependencies [de6ee5d]
- Updated dependencies [891e03b]
- Updated dependencies [cb47283]
- Updated dependencies [404b018]
- Updated dependencies [00d1b78]
- Updated dependencies [61baeca]
- Updated dependencies [20a98b5]
- Updated dependencies [f2db654]
- Updated dependencies [fa75eb8]
- Updated dependencies [774596d]
- Updated dependencies [fa75eb8]
- Updated dependencies [e711f5c]
- Updated dependencies [a602949]
- Updated dependencies [7daf5b3]
- Updated dependencies [e265d10]
- Updated dependencies [0707855]
- Updated dependencies [e3839f4]
- Updated dependencies [0a67b57]
- Updated dependencies [0df0362]
- Updated dependencies [56d4948]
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
- Updated dependencies [f514a3d]
- Updated dependencies [4893e54]
- Updated dependencies [9752641]
- Updated dependencies [db4efe1]
- Updated dependencies [164e75c]
- Updated dependencies [0594e44]
- Updated dependencies [566f850]
- Updated dependencies [e4aeb91]
- Updated dependencies [ad7e6ac]
- Updated dependencies [7b5c7b3]
- Updated dependencies [c9aa79c]
- Updated dependencies [84ae987]
- Updated dependencies [7b0e91d]
- Updated dependencies [1d57cbf]
- Updated dependencies [43193e4]
- Updated dependencies [6548ae9]
- Updated dependencies [a2d35a8]
- Updated dependencies [dfd07de]
- Updated dependencies [e75f5fd]
- Updated dependencies [bb76bed]
- Updated dependencies [1df2b19]
- Updated dependencies [7944eae]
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
- Updated dependencies [b37663a]
- Updated dependencies [c4b0995]
- Updated dependencies [f82be04]
- Updated dependencies [147ff65]
- Updated dependencies [be941d8]
- Updated dependencies [b639f26]
- Updated dependencies [929db14]
- Updated dependencies [4faf606]
- Updated dependencies [9a541c0]
- Updated dependencies [4fb1e39]
- Updated dependencies [3d54930]
- Updated dependencies [8612fd8]
- Updated dependencies [18e4a35]
- Updated dependencies [1ec5796]
- Updated dependencies [7f18bbe]
- Updated dependencies [4201798]
- Updated dependencies [8fc6c25]
- Updated dependencies [39dbe36]
- Updated dependencies [f46ca03]
- Updated dependencies [12f7243]
- Updated dependencies [d2ff254]
- Updated dependencies [f1419bc]
- Updated dependencies [bd4e1af]
- Updated dependencies [201ee3a]
- Updated dependencies [502a40c]
- Updated dependencies [ac929fa]
- Updated dependencies [8deebf8]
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
- Updated dependencies [581c202]
- Updated dependencies [6dd3dc7]
- Updated dependencies [c7a6f7a]
- Updated dependencies [6af341b]
- Updated dependencies [8278d9c]
- Updated dependencies [73ebf15]
- Updated dependencies [ad1c673]
- Updated dependencies [3ec2aec]
- Updated dependencies [fcb29f7]
- Updated dependencies [0044013]
- Updated dependencies [9716225]
- Updated dependencies [300363e]
- Updated dependencies [56c25eb]
- Updated dependencies [0f9c3ca]
- Updated dependencies [5394ae9]
- Updated dependencies [d5ebd8d]
- Updated dependencies [419f41c]
- Updated dependencies [2fcdc50]
- Updated dependencies [2128771]
- Updated dependencies [e72f2cd]
- Updated dependencies [f93ffbe]
- Updated dependencies [8a8749d]
- Updated dependencies [8b529a9]
- Updated dependencies [ef405cd]
- Updated dependencies [c11f8a3]
- Updated dependencies [8baff58]
- Updated dependencies [dd0c3fc]
- Updated dependencies [8fdb715]
- Updated dependencies [9f858e0]
- Updated dependencies [b39d40f]
- Updated dependencies [8d5efcd]
- Updated dependencies [2bcf3fd]
- Updated dependencies [e32a96e]
- Updated dependencies [74b1f8b]
- Updated dependencies [33cb1d8]
- Updated dependencies [55acf65]
- Updated dependencies [3230edb]
- Updated dependencies [2660c56]
- Updated dependencies [f6a81a2]
- Updated dependencies [7a8851a]
- Updated dependencies [61f1092]
- Updated dependencies [dc67559]
- Updated dependencies [0fed04c]
- Updated dependencies [ca796db]
- Updated dependencies [3ffa099]
- Updated dependencies [6eb8d65]
- Updated dependencies [ea52fd0]
- Updated dependencies [deed6ec]
- Updated dependencies [ee06c2c]
- Updated dependencies [b05c825]
- Updated dependencies [4435b59]
- Updated dependencies [f6e53ad]
- Updated dependencies [0bc0a5b]
- Updated dependencies [b4c35f9]
- Updated dependencies [bc588d1]
- Updated dependencies [3666563]
- Updated dependencies [b072b76]
- Updated dependencies [428c547]
- Updated dependencies [defa0ce]
- Updated dependencies [47e4398]
- Updated dependencies [fc246b3]
- Updated dependencies [c90bcf1]
- Updated dependencies [468e614]
- Updated dependencies [55074ef]
- Updated dependencies [aff2cca]
- Updated dependencies [281c31e]
- Updated dependencies [d8b6b7a]
- Updated dependencies [96a8a1b]
- Updated dependencies [9402a5a]
- Updated dependencies [acb27dc]
- Updated dependencies [17e4cd5]
- Updated dependencies [caa731f]
- Updated dependencies [d68e9c4]
- Updated dependencies [ca49751]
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
- Updated dependencies [85c11ad]
- Updated dependencies [4fefacd]
- Updated dependencies [4a9ba22]
- Updated dependencies [48da240]
- Updated dependencies [1484bc6]
- Updated dependencies [02894e4]
- Updated dependencies [dd3acdd]
- Updated dependencies [cca8cfb]
- Updated dependencies [60fe272]
- Updated dependencies [25088d1]
- Updated dependencies [ce6374e]
- Updated dependencies [aac0c9c]
- Updated dependencies [50c9d05]
- Updated dependencies [7c0a70c]
- Updated dependencies [7c0a70c]
- Updated dependencies [c33abbe]
- Updated dependencies [35f32be]
- Updated dependencies [c63402e]
- Updated dependencies [ac40af9]
- Updated dependencies [280c36b]
- Updated dependencies [f308cb9]
- Updated dependencies [1704898]
- Updated dependencies [4bc2e95]
- Updated dependencies [2214b16]
- Updated dependencies [18eda7f]
- Updated dependencies [bdd804d]
- Updated dependencies [276f5f1]
- Updated dependencies [be38e84]
- Updated dependencies [ddacad2]
- Updated dependencies [74fa02e]
- Updated dependencies [00bcee3]
- Updated dependencies [fdefa41]
- Updated dependencies [2d90527]
- Updated dependencies [25e143a]
- Updated dependencies [008609b]
- Updated dependencies [d2644b5]
- Updated dependencies [e7056a6]
- Updated dependencies [fa1a47b]
- Updated dependencies [6372a63]
- Updated dependencies [5567326]
- Updated dependencies [4e2dd1d]
- Updated dependencies [1f2290d]
- Updated dependencies [8d1b3c4]
- Updated dependencies [71e947e]
- Updated dependencies [cafbb53]
- Updated dependencies [f3346cb]
- Updated dependencies [5a179b2]
- Updated dependencies [64ce439]
- Updated dependencies [0bfb90c]
- Updated dependencies [0361791]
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
- Updated dependencies [1496a5f]
- Updated dependencies [749cf21]
- Updated dependencies [70eb8ea]
- Updated dependencies [da6226c]
- Updated dependencies [ea1c999]
- Updated dependencies [3b5d381]
- Updated dependencies [2895d4f]
- Updated dependencies [a6d67d7]
- Updated dependencies [9871b11]
- Updated dependencies [bf71f50]
- Updated dependencies [250c8d6]
- Updated dependencies [0079b26]
- Updated dependencies [deb1f40]
- Updated dependencies [04188eb]
- Updated dependencies [67df985]
- Updated dependencies [5c8b948]
- Updated dependencies [0f2f802]
- Updated dependencies [52d7e8c]
- Updated dependencies [a80436f]
- Updated dependencies [fddc4ed]
- Updated dependencies [146d7d1]
- Updated dependencies [d4606c6]
- Updated dependencies [0b173cc]
- Updated dependencies [cad5a92]
- Updated dependencies [0a0c8a4]
- Updated dependencies [50cbfa3]
- Updated dependencies [4f9afb3]
- Updated dependencies [1dbae54]
- Updated dependencies [ce53664]
- Updated dependencies [6917f62]
- Updated dependencies [6168d0e]
- Updated dependencies [71d4e51]
- Updated dependencies [dee294e]
- Updated dependencies [8b772b8]
- Updated dependencies [30766fc]
- Updated dependencies [93642c2]
- Updated dependencies [e7c1083]
- Updated dependencies [d69ddc4]
- Updated dependencies [cc7635b]
- Updated dependencies [e511fb2]
- Updated dependencies [ecf6d14]
- Updated dependencies [d687bfd]
- Updated dependencies [b3b6805]
- Updated dependencies [1a47694]
- Updated dependencies [75a1594]
- Updated dependencies [45604ff]
- Updated dependencies [3fd3efb]
- Updated dependencies [c0515d4]
- Updated dependencies [d687bfd]
- Updated dependencies [aa92290]
- Updated dependencies [8168686]
- Updated dependencies [2c0fbb5]
- Updated dependencies [ea93480]
- Updated dependencies [11fa44a]
- Updated dependencies [c461e78]
- Updated dependencies [758963a]
- Updated dependencies [dd942da]
- Updated dependencies [45d642b]
- Updated dependencies [fe61b51]
- Updated dependencies [e1dbf21]
- Updated dependencies [ec96195]
- Updated dependencies [341cafa]
- Updated dependencies [1f7f57b]
- Updated dependencies [ac71ace]
- Updated dependencies [a5e1979]
- Updated dependencies [434eb38]
- Updated dependencies [6125030]
- Updated dependencies [97f9547]
- Updated dependencies [d135b2d]
- Updated dependencies [04b0f76]
- Updated dependencies [b5a9490]
- Updated dependencies [1f8e6a7]
- Updated dependencies [c769d0d]
- Updated dependencies [f55647d]
- Updated dependencies [61a94c0]
- Updated dependencies [530d123]
- Updated dependencies [d7c0289]
- Updated dependencies [d01762f]
- Updated dependencies [c131412]
- Updated dependencies [92664dc]
- Updated dependencies [dd40ea3]
- Updated dependencies [1fcf738]
- Updated dependencies [d2df32e]
- Updated dependencies [55f82ea]
- Updated dependencies [a58c432]
- Updated dependencies [75d050f]
- Updated dependencies [514fce1]
- Updated dependencies [ed475aa]
- Updated dependencies [db80935]
- Updated dependencies [4189871]
- Updated dependencies [15fa91e]
- Updated dependencies [0f41df1]
- Updated dependencies [c8c4f9b]
- Updated dependencies [69228fc]
- Updated dependencies [f8eda6e]
- Updated dependencies [db4ae58]
- Updated dependencies [1062c57]
- Updated dependencies [13374f0]
- Updated dependencies [a68c88c]
- Updated dependencies [8eeb663]
- Updated dependencies [68c0bc4]
- Updated dependencies [403d8bf]
- Updated dependencies [113edcb]
- Updated dependencies [f295579]
- Updated dependencies [08fa7e7]
- Updated dependencies [096c574]
- Updated dependencies [a69aa94]
- Updated dependencies [ec55a80]
- Updated dependencies [938b0de]
- Updated dependencies [cdbc3fc]
- Updated dependencies [cc244a1]
- Updated dependencies [828d404]
- Updated dependencies [5aab64b]
- Updated dependencies [3ac51d6]
- Updated dependencies [2d187ed]
- Updated dependencies [f7fd8bc]
- Updated dependencies [8da03fc]
- Updated dependencies [8fef0a2]
- Updated dependencies [a56308b]
- Updated dependencies [0cc73b0]
- Updated dependencies [f25b421]
- Updated dependencies [8d57bf2]
- Updated dependencies [9706ce9]
- Updated dependencies [06b40ca]
- Updated dependencies [07e5f9b]
- Updated dependencies [3da961d]
- Updated dependencies [a573d78]
- Updated dependencies [62bef8b]
- Updated dependencies [5b1c52a]
- Updated dependencies [2f80e64]
- Updated dependencies [4ee069d]
- Updated dependencies [1af8fa3]
- Updated dependencies [4ee069d]
- Updated dependencies [f93932d]
- Updated dependencies [edcc92d]
- Updated dependencies [90cf44b]
- Updated dependencies [27f034a]
- Updated dependencies [d69151d]
- Updated dependencies [3452269]
- Updated dependencies [ae0d61d]
- Updated dependencies [718613c]
- Updated dependencies [3029900]
- Updated dependencies [8cbfa3c]
  - @oppenheimer/frontend-consumer@2.0.0
  - @oppenheimer/translations@0.4.0
  - @oppenheimer/shared@0.4.0
  - @oppenheimer/api-client@0.4.0
  - @oppenheimer/frontend-core@0.4.0
  - @oppenheimer/frontend-mobile@0.2.0
  - @oppenheimer/design-system-mobile@0.3.0
  - @oppenheimer/auth@0.3.0
  - @oppenheimer/env@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [4943eff]
- Updated dependencies [e209380]
- Updated dependencies [a93cf5d]
- Updated dependencies [55e1d1a]
- Updated dependencies [9c3e158]
- Updated dependencies [68348a6]
- Updated dependencies [719859f]
  - @oppenheimer/shared@0.2.0
  - @oppenheimer/frontend-core@0.2.0
  - @oppenheimer/api-client@0.2.0
  - @oppenheimer/translations@0.2.0
