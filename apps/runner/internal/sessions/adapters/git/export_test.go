package git

// CredentialSigns lets the classifier test walk the table needsCredential reads.
var CredentialSigns = credentialSigns

// Lock lets a test be the create a second one waits for.
var Lock = (*Client).lock

// LockClaiming lets a test leave what a killed claim leaves.
const LockClaiming = lockClaiming

// MarkedGroups lets a test read a process table of its own.
var MarkedGroups = markedGroups
