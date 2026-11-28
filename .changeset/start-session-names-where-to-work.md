---
"@oppenheimer/api": patch
---

A bot's `start_session` that names no project_id and no folder is refused in
the turn that made it, before any card, with the way to call again: the
project id `create_project` or `list_projects` already answered, or the
person asked when more than one project could fit. A repository given
without its project says so by name. Nothing is looked up or picked for
the call, and nothing starts until the retry names the project.
`create_project`'s answer tells the bot to pass the new id as `project_id`.
