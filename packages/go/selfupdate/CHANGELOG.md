# @oppenheimer/go-selfupdate

## 0.2.0

### Minor Changes

- 48e1255: On macOS the runner ships as `OppenheimerRunner.app`, signed with a Developer
  ID and notarized, and runs from one fixed path, `~/.oppenheimer/bin/OppenheimerRunner.app`,
  which an update swaps in place. macOS keeps the runner's permissions
  (Documents, Desktop, network volumes, Full Disk Access, the local network)
  for the signed bundle, so a Mac no longer asks for them again after every
  update. A Mac a runner from before the bundle updated reinstalls its own
  version as the bundle at its next quiet moment. `selfupdate.UnpackTree`
  extracts a directory, such as the bundle, from a release archive.

### Patch Changes

- a3f01c5: An update that fails is recovered from. A release that was rolled back is not
  installed again until a newer one appears or a person asks for it. A release
  that crashes early in its start is rolled back too, and an ordinary restart in
  the first five minutes no longer counts as a crash. An update waits for
  working sessions and attached terminals, and a runner the control plane refuses
  as too old updates at once. A new version is flushed to disk before it is
  linked.
- d11d683: Unpacking a release whose binary is over 256 MB fails instead of installing the first 256 MB of it.
