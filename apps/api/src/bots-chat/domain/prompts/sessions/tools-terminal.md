<!-- What the terminal tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-terminal-tools.factory.ts`, `bot-terminal.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: session-id -->

The terminal (from open_terminal or sessions_list). Required.

<!-- fragment: wait-fields-wait-for -->

A regular expression (RE2) to wait for on a line of the screen, such as your prompt coming back (`\$ $`) or `password:`. Without it the call waits wait_seconds.

<!-- fragment: wait-fields-wait-seconds -->

How long to wait, at most, before reading the screen. Default {{defaultTerminalWaitSeconds}} s; at most {{terminalWaitMaxSeconds}} s.

<!-- fragment: wait-fields-history -->

How many lines above the visible screen to read too. Default none; at most {{terminalHistoryMaxLines}}.

<!-- fragment: open-terminal -->

Opens a blank terminal on a host for interactive work.

Opens a blank terminal (a plain shell, no agent) on one of the person's hosts, in a folder there, and returns its session id for type_in_terminal and read_terminal. Use it for interactive work a single run_command cannot do: an ssh login, a program that asks questions, a REPL, a job you watch. The person sees it in the console like any session and can take over. The host must allow it: its exec mode must be `full` (set it with set_host_settings, on the person's word). Wait for its prompt (wait_for) before you rely on it. For one command that finishes by itself, use run_command. For work on code, use sessions_start.

<!-- fragment: open-terminal-folder -->

An absolute folder on the host to start in: your own folder there (the cwd run_command reports), or another the person names. Required.

<!-- fragment: open-terminal-host-id -->

The host (from list_hosts). Default: your home host.

<!-- fragment: open-terminal-name -->

A short name for the terminal. Default "Terminal".

<!-- fragment: open-terminal-host-offline-opens -->

The host is offline: it opens when the host comes back.

<!-- fragment: open-terminal-content -->

Opened terminal {{sessionId}} on host {{hostId}} in {{folder}}.{{offline}} Wait for its prompt (wait_for) before you rely on it.

<!-- fragment: type-in-terminal -->

Types text and keys into a blank terminal, then returns its screen.

Types into a blank terminal from open_terminal, as a person would, then waits and returns the screen. `text` is typed literally: a command line or an answer. `keys` are pressed after it by name: Enter runs a command, C-c interrupts, C-d ends input, Tab, Escape, and the arrows. So a command is text plus keys ["Enter"]. Wait for something that shows the command finished (wait_for your prompt, or a program's question), not a fixed time. Never type a password or secret: when a program asks for one, tell the person to type it in the console. If the answer says what you gave may already have been typed, read the screen with read_terminal before typing again.

Limits: text is at most {{terminalTextMax}} characters; at most {{terminalKeysMax}} keys a call; waits are at most {{terminalWaitMaxSeconds}} s.

<!-- fragment: type-in-terminal-text -->

What to type, literally: a command line or an answer. Optional if keys are given.

<!-- fragment: type-in-terminal-keys -->

Keys to press after the text, in order, e.g. ["Enter"]. Default none.

<!-- fragment: type-in-terminal-nothing-type-give -->

Nothing to type: give text, keys or both. To only look, use read_terminal.

<!-- fragment: read-terminal -->

Reads a blank terminal's screen, optionally after a pattern shows.

Reads the screen of a blank terminal from open_terminal, after waiting for a pattern to show if you give one (a job finishing, a prompt coming back). It types nothing. Use it to check on a job, or after type_in_terminal returned a screen that was not yet final. Its wait fields work as type_in_terminal's.

Limits: waits are at most {{terminalWaitMaxSeconds}} s.

<!-- fragment: refusals-exec-006-meaning -->

this host does not let bots drive a terminal: its exec mode is not full

<!-- fragment: refusals-exec-006-advice -->

Ask the person to allow it, then turn it on with set_host_settings (exec_mode `full`) and open the terminal again.

<!-- fragment: refusals-exec-007-meaning -->

that session is not a blank terminal; use open_terminal to get one

<!-- fragment: refusals-sess-001-meaning -->

that session is not on this host; take the id from sessions_list

<!-- fragment: refusals-invalid-pattern-meaning -->

wait_for is not a valid regular expression; fix the pattern and call again

<!-- fragment: maybe-typed -->

What you gave may already have been typed: read the terminal before typing again.

<!-- fragment: describe-terminal-waited-pattern-if -->

Waited {{waited}}; the pattern, if you gave one, did not show yet.

<!-- fragment: describe-terminal-host-offline-nothing -->

The host is offline: nothing was typed or read.

<!-- fragment: describe-terminal-runner-host-too -->

The runner on that host is too old to drive a terminal: nothing was typed. Update it with update_host_runner, then try again.

<!-- fragment: describe-terminal-host-did-answer -->

The host did not answer in time; whether the keys were typed is unknown. Read the terminal before typing again.
