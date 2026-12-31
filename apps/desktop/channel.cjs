/** The channel a version is released on: a pre-release part (0.2.0-beta.1) makes it a beta. */
function channelOf(version) {
  return version.includes('-') ? 'beta' : 'stable';
}

module.exports = { channelOf };
