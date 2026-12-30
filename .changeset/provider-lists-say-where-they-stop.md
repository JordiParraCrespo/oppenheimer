---
"@oppenheimer/api": minor
"@oppenheimer/backend-core": patch
---

A list read from GitHub, Google Calendar or Cursor says when the provider had
more than is read: `stoppedShort` on the pages of an installation's
repositories, a repository's branches and Cursor's repositories, and on each
account of a Google calendar read. A repository past the cap is asked for by
its id instead of answering as missing, and a pull request whose files or
reviews were cut short is never put in the quick lane. Two writes to one GitHub
installation, calendar event, Google connection or outgoing mail no longer
undo each other. A Google or Cursor call that never got an answer says so
without quoting the network error, which stays in the log.
