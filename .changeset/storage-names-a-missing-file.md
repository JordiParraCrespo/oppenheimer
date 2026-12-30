---
"@oppenheimer/backend-storage": patch
"@oppenheimer/api": patch
---

Reading a stored file that is not there fails with `StoredFileMissingError` on both the local and the S3 back-end, and the local one no longer throws a Nest HTTP exception. An S3 bucket that does not exist is reported as the failure it is, instead of reading as a bot with no saved home.
