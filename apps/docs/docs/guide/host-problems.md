---
title: When a host is not well
description: Finding out what is wrong with a host and how to fix it with oppenheimer-runner doctor, and the report file to send with a bug.
sidebar_position: 2.5
---

When a terminal says the host is offline, **How to fix** gives the commands to run on the host (`oppenheimer-runner status`, the log, a reinstall) and a troubleshooting prompt you can hand to an agent there.

While a host is connected, its card in **Settings → Hosts** shows what its runner finds wrong with it and what to do, such as a disk almost full or sessions that are not being saved. A card with no problems on it is a host that is well; one that could not be checked says so. **Check again** asks the host once more.

`oppenheimer-runner doctor` on the host checks what sessions depend on (the service, the pairing, the connection, `git` and `tmux`, the disk, the work folder, whether sessions are being saved, the last update, recent crashes) and says, for each thing that is wrong, since when and what to do. It works with the runner stopped too, and when the runner's own folder is what broke. It exits 1 when something keeps the host from being used, so a script can ask it, and `--json` prints the same for a program.

`oppenheimer-runner doctor --report FILE` also writes a file to send with a bug report: what the checks found, the end of the runner's logs, its last crashes and what it is doing now. It names the machine's folders, accounts and sessions, so read it before you send it.

Each problem has a code (`DOCTOR_033`), explained in [what `runner doctor` finds](../errors.md#what-runner-doctor-finds).
