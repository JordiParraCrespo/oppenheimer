---
'@oppenheimer/api': patch
'@oppenheimer/api-contracts': patch
'@oppenheimer/api-client': patch
---

A host's IP address now leaves its timeline 90 days after the host was last seen
on it (`RETENTION_HOST_NETWORK_DAYS`), as it already left the host's list of
networks. The entry stays, with the place and the operator.

Two runs of one automation set to queue no longer start together. What GitHub
says moved on a pull request, and the notice that a session has gone quiet, now
survive a restart of the API. One host, run or pull request that fails no longer
holds back the others handled with it.

A routine that watches a Gmail account whose id was sent in capitals now fires:
it was accepted, and never did. One saved before this release starts to fire once
it is saved again.
