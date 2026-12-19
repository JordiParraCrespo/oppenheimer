<!-- What the host command tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-host-command-tools.factory.ts`, `bot-host-command.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: run-command -->

Runs one program on a host and returns its exit code and output.

Runs one program on one of the person's hosts, for a quick command or script: `python3 report.py`, `git status`, `ls -la`. It returns the exit code, stdout and stderr. argv is the program and its arguments, run directly with no shell: pipes, `&&`, redirects and `$VAR` are plain text unless the program is a shell (`bash -c "…"`), which the host must allow. It starts in your own folder on that host, kept between calls, unless cwd names another. stdin is empty, so to run a script you write, write it in one call (`python3 -c` code that writes the file) and run it in the next. The host's exec policy decides what may run; by default nothing. Change it with set_host_settings only when the person has asked for the work. Never try another program to get around a refusal. Longer work, or changing code in a repository, is a session: sessions_start.

Limits: each call lasts at most {{runCommandMaxTimeoutSeconds}} s. Output keeps the last 32 KB of each stream.

<!-- fragment: run-command-argv -->

The program, then its arguments, each one element: ["python3", "report.py", "--since", "7d"]. Required.

<!-- fragment: run-command-host-id -->

The host to run on (from list_hosts). Default: your home host.

<!-- fragment: run-command-cwd -->

An absolute folder on the host to run in. Default: your own folder there.

<!-- fragment: run-command-timeout-seconds -->

How long it may run before it is stopped. Default {{hostExecDefaultTimeoutSeconds}} s.

<!-- fragment: refusals-exec-001 -->

running commands is switched off on this host

<!-- fragment: refusals-exec-002 -->

this program is not on the host’s allowlist

<!-- fragment: refusals-exec-003 -->

the folder to run in is missing or unusable

<!-- fragment: refusals-exec-004 -->

the program could not be started, or the host is already running 8 commands

<!-- fragment: refusals-exec-005 -->

the host’s own exec policy file cannot be read

<!-- fragment: refusals-exec-001-advice -->

If the person asked for the work, turn it on with set_host_settings (exec_mode) and try again; otherwise tell them.

<!-- fragment: refusals-exec-002-advice -->

If the person asked for it, add it with set_host_settings (exec_allow) and try again; otherwise tell them.

<!-- fragment: refusals-exec-003-advice -->

Pass cwd as an absolute folder on the host, or leave it out.

<!-- fragment: refusals-exec-004-advice -->

Check the program's name and path; if the host is busy, wait and try again.

<!-- fragment: refusals-exec-005-advice -->

Tell the person: it needs a look on the host.

<!-- fragment: refusal-advice-other -->

If it is the host's policy, see set_host_settings.

<!-- fragment: stopped-at-timeout -->

Stopped at its timeout, before it finished.

<!-- fragment: host-offline -->

{{host}} is offline: nothing ran. Try again when it is back, or use another host.

<!-- fragment: describe-host-command-runner-too-old -->

The runner on {{host}} is too old to run commands: nothing ran. Update it with update_host_runner, then try again.

<!-- fragment: describe-host-command-did-answer-time -->

{{host}} did not answer in time, so whether it ran is unknown. Check before running it again.

<!-- fragment: host-refused -->

{{host}} refused ({{code}}{{meaning}}): {{detail}}. Nothing ran. {{advice}}
