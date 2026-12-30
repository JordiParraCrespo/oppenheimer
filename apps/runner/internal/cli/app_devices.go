package cli

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	devapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/app"

	devdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/domain"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// hostDevices is the device context for the simulators and emulators this
// host offers, the zero module when it offers none. RUNNER_DEVICES names them; unset,
// the host offers whichever are running when a session asks, so a host with
// Argent installed needs no setup. `off` offers none.
//
// Only the daemon looks (discover): it holds the one pool that knows which
// session has which device. A host-side `runner sessions create` builds its
// own App, and a pool of its own there would hand out a device the daemon
// already gave another session.
func hostDevices(discover bool, screenWidthSpec string) (devices.Module, error) {
	spec := strings.TrimSpace(os.Getenv(layout.EnvDevices))
	if strings.EqualFold(spec, "off") {
		return devices.Module{}, nil
	}
	offered, err := devdomain.ParseDevices(spec)
	if err != nil {
		return devices.Module{}, fmt.Errorf("%s: %w", layout.EnvDevices, err)
	}
	screenWidth, err := layout.DeviceScreenWidth(screenWidthSpec)
	if err != nil {
		return devices.Module{}, err
	}
	argentHome := ""
	if home, err := os.UserHomeDir(); err == nil {
		argentHome = filepath.Join(home, ".argent")
	}
	return devices.New(devices.Deps{
		Devices:         offered,
		Discover:        discover && spec == "",
		SimulatorServer: os.Getenv(layout.EnvArgentSimulatorServer),
		ToolsURL:        os.Getenv(layout.EnvArgentToolsURL),
		ToolsToken:      os.Getenv(layout.EnvArgentToken),
		ArgentHome:      argentHome,
		AndroidHome:     os.Getenv("ANDROID_HOME"),
		ScreenWidth:     screenWidth,
	}), nil
}

// findDevices is the daemon's: it looks for the host's running devices when
// RUNNER_DEVICES named none, and keeps them for the sessions' environment.
func (a *App) findDevices() (devices.Module, error) {
	if a.Devices.Service == nil {
		found, err := hostDevices(true, a.setting(layout.EnvDeviceScreenWidth))
		if err != nil {
			return devices.Module{}, err
		}
		a.Devices = found
	}
	return a.Devices, nil
}

// pinDevice gives the session its device, when the host offers one: the
// serial in its environment (adb reads ANDROID_SERIAL). A host whose devices
// are all held gives the session none, and the console says so when it asks
// for the screen.
func pinDevice(service *devapp.Service, session sessionsdomain.Session) (map[string]string, *devdomain.Device) {
	if service == nil {
		return nil, nil
	}
	device, err := service.ForSession(session.ID)
	if err != nil {
		return nil, nil
	}
	env := map[string]string{"OPPENHEIMER_DEVICE": device.Serial}
	if device.Platform == devdomain.Android {
		env["ANDROID_SERIAL"] = device.Serial
	}
	return env, &device
}

// writeSessionNote tells the session's agent what the console shows of its
// work beside the terminal: the ports it listens on, when the host forwards
// them, and its device, when it has one. A folder session gets none: the
// folder is the person's own, and nothing is written into it.
func writeSessionNote(session sessionsdomain.Session, previews bool, device *devdomain.Device) {
	path := session.Note()
	if path == "" {
		return
	}
	note := "# This session\n" + helpersNote + recallNote
	if previews {
		note += previewNote
	}
	if device != nil {
		note += fmt.Sprintf(deviceNote, device.Name, device.Serial)
	}
	// Best effort: the session works either way, and the environment still
	// names its device.
	_ = os.WriteFile(path, []byte(note), 0o600)
}

// helpersNote points the agent at the manual for working with other agents
// on this host, which the runner prints itself (`runner --skill`).
const helpersNote = `
## Other agents on this host

You can start other agents as sessions of your own, give them work and wait
for them. Run ` + "`runner --skill`" + ` once for how, before you do.
`

// recallNote is the catch-up a person asks for when they come back to a
// session, adapted from pstack's `recall`: the session's own record (its
// branch, its pull request, its helpers) rebuilt into one short brief. It is
// in the note rather than `runner --skill` because the person asks for it,
// not the agent. The agent also gives it unasked when it finishes a task, so
// every session on Oppenheimer ends with one.
const recallNote = `
## When the person asks you to recall

When the person asks you to recall, recap or catch them up ("where are we",
"what were you doing"), rebuild where this session stands before you answer,
and change nothing on the way:

- your conversation so far, and what you were last asked;
- the checkout: the branch, ` + "`git status`" + `, and ` + "`git log`" + ` since it
  left its base;
- its pull request, if it has one: its state, its checks, and the review
  comments still open;
- your helpers: ` + "`runner sessions children`" + `.

Then answer in four sentences of plain words, in this order, and nothing
else: what was done; where it stands (done, open, in progress, blocked), with
the pull request's link; what waits on the person, with your pick, or
"Nothing waits on you."; and the one next move. No headings, bullets or
status tags. Say "unknown" for what you could not find.

## When you finish a task

When you finish a task, end your last message with the recap above, unasked,
kept to this session.
`

// previewNote is how a dev server reaches the console's Browser tab.
const previewNote = `
## Previewing what you build

The person reading this session sees any port your processes listen on
(1024 and up) in the console's Browser tab. It reaches the port through
this host's runner, from their own browser, wherever they are.

- Start dev servers on localhost (or every address) and leave them running
  in the background, so the preview stays up while you work.
- The server sees requests as from localhost:<port>: you need no allowed
  hosts, public URL or CORS setting for the preview.
- A page cannot call another port directly. In the reader's browser,
  http://localhost:3001 is their own machine, so a front end that calls
  its API that way breaks in the preview. Call the API on the page's own
  origin (fetch("/api/...")) and proxy it in the dev server: Vite's
  server.proxy, Next.js rewrites, the proxy field of Create React App,
  webpack devServer.proxy. Hot reload's websocket works as it is.
`

// deviceNote names the session's device: its name, then its serial.
const deviceNote = `
## This session's device

This session has its own %[1]s: %[2]s. The person reading the session
watches and taps the same device from the console, beside the terminal.

- Pass %[2]s as the udid (or device_id) to every Argent tool. Do not call
  list-devices to pick one, and do not boot, shut down or use any other
  device on this host: other sessions own them.
- Plain adb already targets it (ANDROID_SERIAL).
- The person can move this session onto another device from the console.
  This note then names the new one, while your environment's
  OPPENHEIMER_DEVICE and ANDROID_SERIAL keep the old one: this note wins.
  Read it again before you next use a device.
`
