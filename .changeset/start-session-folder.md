---
"@oppenheimer/web": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/shared": minor
"@oppenheimer/translations": patch
---

A task's Start session can open its session in a folder on the host: Folder on host brings New session's folder chip and picker. The picker is shared: its chip and browser are the web kit's `launch` concern (`FolderSelect`, `HostFolderBrowser`), its reads `useHostFolderPicker` in the product package, and its path helpers `@oppenheimer/shared/sessions`.
