// Package devices wires a session's device: the simulators and emulators this
// host offers, one per session, reached through Argent.
package devices

import (
	"log/slog"
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/adapters/argent"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/adapters/jpegfit"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// Deps are the host's devices and where Argent is.
type Deps struct {
	Devices []domain.Device
	// SimulatorServer is Argent's simulator-server binary; empty is the one of
	// the `argent` on PATH, when there is one.
	SimulatorServer string
	// ToolsURL and ToolsToken reach Argent's tool-server.
	ToolsURL, ToolsToken string
	// AndroidHome is the Android SDK, when it is not on the runner's PATH.
	AndroidHome string
	// Discover offers the simulators and emulators running on the host,
	// found whenever a session asks for one. It is the one switch for
	// looking: Devices, when named, are offered as well.
	Discover bool
	// ArgentHome is Argent's own directory (~/.argent), where the
	// tool-server is found when ToolsURL is empty.
	ArgentHome string
	// ScreenWidth is the widest a screen frame goes to a reader, in pixels;
	// 0 sends frames at the device's own resolution.
	ScreenWidth int
}

// Module is the host's devices. The zero value is a host that offers none.
type Module struct {
	Service *app.Service
}

// New builds the module, which offers nothing when the host has no device:
// none named and no discovery, or no simulator-server to stream one with.
func New(d Deps) Module {
	if d.SimulatorServer == "" {
		d.SimulatorServer = argent.SimulatorServer()
	}
	if d.SimulatorServer == "" || (len(d.Devices) == 0 && !d.Discover) {
		return Module{}
	}
	adb := ""
	if d.AndroidHome != "" {
		adb = filepath.Join(d.AndroidHome, "platform-tools", "adb")
	}
	var finder app.Finder
	if d.Discover {
		finder = argent.Finder{ADB: adb}
	}
	return Module{Service: app.New(app.Options{
		Devices: d.Devices,
		Screens: argent.NewScreens(argent.ScreensOptions{Binary: d.SimulatorServer, AndroidHome: d.AndroidHome}),
		Controls: argent.NewControls(argent.ControlsOptions{
			URL: d.ToolsURL, Token: d.ToolsToken, Home: d.ArgentHome,
		}),
		Waker:  argent.ADBWaker{ADB: adb},
		Finder: finder,
		Fitter: jpegfit.Fitter{Width: d.ScreenWidth},
	})}
}

// Route takes the devices' messages off the link. moved is told when a
// person moves a session onto another device.
func (m Module) Route(port link.Port, logger *slog.Logger, moved func(sessionID string, device domain.Device)) link.Route {
	return linkhandler.New(m.Service, port, logger, moved)
}
