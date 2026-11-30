# Session tabs, the one-line bar, and the side pane's launcher

The owner asked on 2026-11-24 to reorganise a session's page after another
product's: open threads as tabs in the window's title bar, and a right panel
that opens on a list of large rows (Review, Terminal, Browser, Files, Side
chats, Source control). The look is rebuilt from screenshots in our own
code (`.agents/answers.md`, 2026-11-16). Each decision below was asked and
answered one at a time that day, mostly over mockups.

## 1. Open sessions are tabs

- **A tab per open session, and per open bot.** "You can open several
  sessions. When a session needs attention it is like tabs." A bot's chat
  inside Sessions (`/sessions/bots/$botId`, `../bots/bots-in-sections.md`) is a tab too.
- **Only on Sessions.** The strip is the bar of a session's page and of a
  bot's chat inside Sessions; Plan, Automations, Pull requests and Settings
  keep their bars. New session has no strip: it is where the plus and
  closing the last tab lead.
- **Opening is arriving.** Clicking a session or a bot in the sidebar, a
  link, the inbox or the address opens its tab, or shows it when it is
  open already. A tab never moves once opened; a new one goes last.
- **Closing** a tab not on screen leaves the page as it is. Closing the one
  on screen shows its neighbour, the one after it, else the one before, as
  a browser does; after the last, New session.
- **The device's.** Which tabs are open is kept in this browser
  (`oppenheimer.sessions.tabs`), the way pins and unread marks are; every
  browser tab on the device agrees through the storage event, and another
  device opens its own. The API never hears of them.
- **A gone session or bot leaves the strip** once its list has answered
  without it; the page on screen keeps its tab, since a session just
  created is on screen before it is listed. The strip scrolls when full,
  with no limit. A shared session's guest has no strip.

On 2026-11-24, once it shipped, the owner asked for New session to keep the
tabs: "on the create new I do not want to disappear the previous tabs". New
session's bar is the strip, the tabs open as they were, ending in a lit New
session tab of its own that is not kept (leaving the page leaves no tab);
the plus steps aside while it shows, and the image's button sits on the
bar's right. The same day, after trying a shorter grey band, the owner set
the bar at 45px (`--tab-bar-h`) with every control in it on the medium
rung, tabs included, and on the same ground as the page under it, the way
a calm app header reads: the terminal's colour on a session, the pane's
on New session, with a hairline at its foot. On New session the reader's
background image lies only under the content below the bar; the bar
keeps its dark ground over it. With no other tab open, New session keeps
the quiet bar it had before the tabs: the sidebar toggle and the image's
button on frosted chips, over an image that runs to the top. The shown
tab stands out by its card and hairline (§2), not by the band around it.

Later that day, after using it, the owner asked for the session's grey on
New session too: "I liked that the tabs have the gray color", "I do not want
to change the top bg header when creating a new session", "so it always
keeps gray, never full black". The tab bar stands on the terminal's ground
(`--term-bg`, the grey in dark, not the canvas's black) on a session, a
bot's chat and New session alike, so it stays the same colour when a
session is created; its 45px, its
hairline and New session's image under the content alone stay. The owner
also found the bar's other controls too big ("this right icons should be
smaller", the Terminal / Chat switch "adapted to the height of the
header"): only the tabs stand on the medium rung, and the toggles, the +,
Share and the menus go back to the small one with its small glyph, the
Terminal / Chat pill as tall as they are. On that grey the shown tab's card
had lost its lift (it was the same colour), so it takes the step above it
(`--card-active`), the contrast the owner asked to recover.

## 2. What a tab shows

The shown tab stands on the canvas inside a hairline; the rest are flat,
a hairline between two of them, their close appearing on hover. A long name
fades out rather than ending in an ellipsis. The mark is the agent's
(`AgentMark`) or the bot's face. What it needs from the reader is the dot
its sidebar row draws, on the mark: amber while it waits on you, blue once
it is ready for review or marked unread; its name shimmers while the agent
works.

Every tab is one width whatever its name, shrinking alike as more open. On
2026-11-27 the owner found them too wide and saw them jump when a session
was created ("there should be no layout shift when creating a new session,
maybe we should preallocate"): a tab is 160px while the strip has room
(240px before), down to 96px, and on New session the plus that steps aside
keeps its room, so the lit New session tab turns into the session's tab in
its place and no other tab moves.

On 2026-11-30 the owner found the strip still shifting when they stepped
from New session onto another tab, its New session tab gone ("when I
created a new tab and click into another open I do not want a layout
shift. Therefore keep the new tab opened"). New session is now a kept tab:
arriving on it opens it, at the strip's end, and it stays there, unlit,
while another tab is on screen, the plus still stepping aside with its room
kept, so stepping between New session and the tabs moves nothing. Its close
shuts it (on screen, the strip's last tab is shown; it has none when it is
the only page), and creating the session shuts it, the session's tab landing
where it stood. Like the other tabs it is kept in this browser
(`oppenheimer.sessions.tabs.new`).

## 3. One line

The bar is one line: the sidebar toggle, "Back to task" when there is one,
the tabs, and on the right Terminal and Chat as two quiet square icons (the
view on screen lit), a hairline, the side pane's toggle and Share as an
icon, lit while the session is shared. The session's branch or folder, its
state word and what its agent said it waits on move to its tab's tooltip.
Asked whether a second line should keep them in view, the owner chose one.

## 4. The side pane's launcher

The empty side pane (`side-pane.md`) opens on large rows, centred: **Terminal**,
**Browser** (when offered), **Side chats**, then **Simulator** and
**Desktop** when this console and deployment show them. Side chats slides
to a second list: another agent in this worktree, another session on any
host, a bot. Each of those slides to its pick as before. The owner chose to
fold the three under Side chats so the list stays short.

## 5. What came next, and what waits

- **Review** (decided, the next two pull requests): a launcher row with the
  branch's changes ("5 files · +186 −14"), opening the changed files as
  cards with their diffs. It opens on everything since the branch left its
  base, commits and uncommitted edits, with Uncommitted, Last turn and a
  turn picked from the chat beside it. A note on a diff line collects with
  the others, and Send to agent sends them as one chat message, each with
  its file and line. It refreshes when a turn ends and from its button,
  never on a timer, and only the owner sees it. The runner reads the
  worktree's changes over the link; the API serves them to the owner.
- **Postponed** by the owner the same day: **Files** (a tree and a
  viewer), the **Editor** view (the file tree or the changed files on the
  left, the file or the diffs in the middle, the chat docked on the right)
  and **Source control** (stage, commit, push, open a pull request). The
  view switch is Terminal and Chat until Editor comes.
