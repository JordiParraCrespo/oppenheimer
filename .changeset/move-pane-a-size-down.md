---
"@oppenheimer/design-system-web": patch
"@oppenheimer/web": patch
---

A row menu's Move to project pane (a session's, a bot's) is the size of the menu it opens from: 190px wide (from 272px), its search field 28px with 13px type (from 34px and 14px). `SearchList` takes `size="sm"` for a field inside a menu.
A search pane's "Nothing matches" line wraps a long query with no spaces instead of clipping it.
