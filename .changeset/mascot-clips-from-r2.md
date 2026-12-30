---
'@oppenheimer/web': minor
---

The bots' characters play their clips from `videos.oppenheimer.build`, a public
bucket, instead of from the console itself. A browser that cannot reach that
host shows each character standing still. A console behind its own
Content-Security-Policy needs `media-src https://videos.oppenheimer.build`.
A bot whose computer is already offline when the page opens is asleep at once.
