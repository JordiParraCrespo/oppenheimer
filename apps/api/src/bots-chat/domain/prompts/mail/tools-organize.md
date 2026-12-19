<!-- What the mail organize tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-mail-organize-tools.factory.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: account -->

Which Gmail account: its account id, its address, or its name, as list_gmail_accounts gives them. Required.

<!-- fragment: ids -->

{{what}} ids, as search_mail and read_mail_thread give them; at most {{mailOrganizeMax}}. Give thread_ids, message_ids or both: at least one id in all.

<!-- fragment: label-names -->

Labels by name or id, as list_mail_labels gives them. Default none.

<!-- fragment: resolved-names -->

Leave out: Oppenheimer fills it in.

<!-- fragment: mark-mail -->

Marks Gmail threads or messages read or unread, starred or not, important or not.

Give only the marks to change. Searching and reading mark nothing; only this tool does.

Limits: at most {{mailOrganizeMax}} threads or messages at once.

<!-- fragment: mark-mail-read -->

true marks read, false unread. Default: left as it is.

<!-- fragment: mark-mail-starred -->

true stars, false takes the star off. Default: left as it is.

<!-- fragment: mark-mail-important -->

true marks important, false not important. Default: left as it is.

<!-- fragment: label-mail -->

Adds or removes Gmail labels on threads or messages.

Name each label as list_mail_labels gives it; create_label makes a new one. To take mail out of the inbox, use archive_mail rather than removing INBOX. To trash mail, use trash_mail.

Limits: at most {{mailOrganizeMax}} threads or messages at once.

<!-- fragment: label-mail-add -->

Labels to put on, by name or id: up to {{labelsMax}}. Default: none.

<!-- fragment: label-mail-remove -->

Labels to take off, by name or id: up to {{labelsMax}}. Default: none.

<!-- fragment: archive-mail -->

Takes Gmail threads out of the inbox, keeping them in All Mail.

They keep their labels and come back to the inbox on a reply. To trash mail, use trash_mail; for trashed mail, untrash_mail.

Limits: at most {{mailOrganizeMax}} threads at once.

<!-- fragment: trash-mail -->

Moves Gmail threads to Trash, where Gmail keeps them for 30 days.

It asks the person first unless your permissions allow it. Nothing is deleted for good: untrash_mail brings them back until Gmail empties Trash.

Limits: at most {{mailOrganizeMax}} threads at once.

<!-- fragment: untrash-mail -->

Brings Gmail threads back from Trash to where they were.

It works until Gmail empties Trash, 30 days after trash_mail.

Limits: at most {{mailOrganizeMax}} threads at once.

<!-- fragment: create-label -->

Creates a Gmail label, which label_mail can then put on mail.

Use "Parent/Child" to nest it. The label shows in the person's label list.

Limits: a name of at most {{labelNameMax}} characters.

<!-- fragment: label-change -->

No label {{missing}} in this account. list_mail_labels gives them; create_label makes a new one.

<!-- fragment: assert-changes -->

Nothing to change. Call again with the marks to set, or the labels to put on or take off.

<!-- fragment: assert-not-reserved -->

Trash, Spam, Drafts and Sent are not labels a bot puts on mail. Use trash_mail to trash it.

<!-- fragment: assert-targets-name-threads-messages -->

Name the threads or messages to change: call again with their ids from search_mail.

<!-- fragment: assert-targets-once-one-call -->

{{count}} at once; one call changes at most {{mailOrganizeMax}}. Split them over several calls.

<!-- fragment: create-label-name -->

The label's name; "Parent/Child" nests it. Required.
