package link

import "context"

// Port is the runner's link as a context's link adapter holds it: what it
// sends, the lanes its commands run on, and the daemon's lifetime, which a
// command outlives a dropped link on.
type Port interface {
	Send(message any) error
	// SendFrame sends bytes under an attachment id.
	SendFrame(ctx context.Context, attachmentID uint32, bytes []byte) error
	// Streams is the link's open attachments.
	Streams() *Streams
	// Fail answers commandID with command.failed, its code read off err.
	Fail(commandID string, err error)
	// Run queues job, what m asks for, on lane, after the jobs already waiting
	// there.
	Run(lane string, m Body, job func())
	// Go runs job, what m asks for, at once and off the read loop, beside
	// whatever else is running.
	Go(m Body, job func())
	Life() context.Context
}

// Route is a context's share of the link: the messages it takes, the
// capabilities its hello names, and what it does when a new link comes up.
// The daemon registers each route (daemon/link_routes.go) and dispatches to it.
type Route interface {
	// Takes is each message the context takes, and what it does with it.
	Takes() []Take
	Capabilities() []string
	LinkUp()
}
