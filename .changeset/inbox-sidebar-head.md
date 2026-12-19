---
"@oppenheimer/web": patch
"@oppenheimer/frontend-web": minor
"@oppenheimer/design-system-web": minor
---

The Inbox's list is headed as every sidebar list is (Sessions' small muted
label, the unread count and quiet buttons) with its rows inset and rounded,
and the deck's place and progress sit in the page bar instead of a toolbar of
their own under it. The design system adds `InboxPosition`; the shell drops
the `bar: 'own-on-phone'` route option, which only the Inbox used.
