---
"@oppenheimer/frontend-consumer": patch
---

A session's chat leaves out the lines the host types into the agent in an
`<oppenheimer from=…>` frame: a pull request's event, a wake the agent set,
a child session's report. The agent still wakes on them and the terminal
still shows them; the agent's answer reads on in the turn before.
