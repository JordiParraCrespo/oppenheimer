package daemon

import (
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp"

	desktopapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/app"
	devapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	portsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/terminal"
	tgapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/app"
	waapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
)

// A hello naming more capabilities than the control plane takes is refused
// whole and the host never links: 0.1.24 went offline on every host with all
// its features on when whatsapp.react made 33 against a cap of 32. A host with
// every feature on stays well under the cap.
func TestTheHelloWithEveryFeatureOnFitsTheControlPlanesCap(t *testing.T) {
	h := everyFeatureOn()
	named := h.capabilities()
	if len(named)*2 > link.HelloCapabilitiesMax {
		t.Fatalf("a host with every feature on names %d capabilities; the control plane takes %d: "+
			"raise HELLO_CAPABILITIES_MAX in packages/shared before this runner ships",
			len(named), link.HelloCapabilitiesMax)
	}
	seen := map[string]bool{}
	for _, capability := range named {
		if seen[capability] {
			t.Fatalf("the hello names %q twice", capability)
		}
		seen[capability] = true
	}
	// The whole list, in no order: a capability moved from the fixed list to
	// the route that serves it (or dropped on the way) is still named. A
	// regression is a feature the relay never asks this host for.
	want := []string{
		link.CapabilitySessionImage, link.CapabilitySessionCreateImages, link.CapabilitySessionFiles,
		link.CapabilityRepositoryPrepare, link.CapabilitySessionFolder, link.CapabilityFsList, link.CapabilityFsFind,
		link.CapabilityAttachmentChat, link.CapabilityAttachmentChatOlder, link.CapabilityAttachmentChatImage, link.CapabilityAttachmentHistory, link.CapabilityAttachmentInputReceived,
		link.CapabilitySessionCloud, link.CapabilitySessionCloudCodexThreads, link.CapabilitySessionCloudReply,
		link.CapabilitySessionWatch, link.CapabilitySessionTeleport, link.CapabilitySessionCloudAntigravity,
		link.CapabilitySharedPreview, link.CapabilityTranscriptRead, link.CapabilityHostExec, link.CapabilityBotTurn, link.CapabilityBotHome, link.CapabilityBotHomeWrite, link.CapabilityBotComputer, link.CapabilityBotJob, link.CapabilityBotTools, link.CapabilityBotGuests, link.CapabilityBotSubscription, link.CapabilityTerminalDrive,
		link.CapabilityComputerUse, link.CapabilityBrowserUse, link.CapabilityBrowserVerified,
		link.CapabilityHostSettings, link.CapabilityHostRemoteControl, link.CapabilityHostPreferences, link.CapabilityHostDiagnose,
		link.CapabilitySessionWindowsList, link.CapabilitySessionWindowAgent, link.CapabilitySessionChangesRead,
		link.CapabilityAttachmentDirect, link.CapabilityAttachmentDirectProof,
		link.CapabilityWhatsapp, link.CapabilityWhatsappVoice, link.CapabilityWhatsappVoiceSend,
		link.CapabilityWhatsappImage, link.CapabilityWhatsappReact, link.CapabilityTelegram,
	}
	if got := slices.Sorted(slices.Values(named)); !slices.Equal(got, slices.Sorted(slices.Values(want))) {
		t.Fatalf("the hello names\n%v\nwant\n%v", got, slices.Sorted(slices.Values(want)))
	}
}

// everyFeatureOn is a handler holding every optional service the hello names
// a capability for. capabilities() reads only whether each is there.
func everyFeatureOn() *linkHandler {
	h := &linkHandler{
		devices: devices.Module{Service: new(devapp.Service)},
		ports:   ports.Module{Service: new(portsapp.Service)},
		desktop: desktop.Module{Service: new(desktopapp.Service)},
	}
	h.route(terminal.New(terminal.Options{Answerer: new(direct.Answerer)}, linkPort{h}))
	whatsApp, _ := whatsapp.Module{Service: new(waapp.Service)}.Route(linkPort{h})
	h.route(whatsApp)
	bot, _ := telegram.Module{Service: new(tgapp.Service)}.Route(linkPort{h})
	h.route(bot)
	return h
}
