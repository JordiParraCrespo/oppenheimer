package whatsmeow

import (
	"context"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// chatsSettle is how long the device waits after a change to its groups or
// contacts before it reads the list again: a full contact sync is hundreds of
// events, read once.
const chatsSettle = 3 * time.Second

// chatsEvery is the least time between two reads of the list: each asks
// WhatsApp for every group the number is in, which a busy community could
// otherwise have it ask every few seconds.
const chatsEvery = time.Minute

// groupNameTTL is how long a group's subject is trusted before it is read
// again: a rename shows within the hour.
const groupNameTTL = time.Hour

type groupName struct {
	name string
	at   time.Time
}

// readChatsSoon reads the device's chats once the changes around it settle,
// and no sooner than chatsEvery after the last read.
func (d *Device) readChatsSoon(client *whatsmeow.Client, listener app.Events) {
	d.chatsMu.Lock()
	defer d.chatsMu.Unlock()
	if d.chatsTimer != nil {
		d.chatsTimer.Stop()
	}
	wait := max(chatsSettle, chatsEvery-time.Since(d.chatsAt))
	d.chatsTimer = time.AfterFunc(wait, func() {
		_ = crash.Contain("reading WhatsApp's chats", func() { d.tellChats(client, listener) })
	})
}

// tellChats hands the listener the number's groups and contacts.
func (d *Device) tellChats(client *whatsmeow.Client, listener app.Events) {
	if d.current() != client {
		return
	}
	d.chatsMu.Lock()
	d.chatsAt = time.Now()
	d.chatsMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	chats, err := readChats(ctx, client)
	if err != nil {
		d.logger.Warn("whatsapp: the number's groups and contacts could not be read", slog.Any("error", err))
		return
	}
	for _, c := range chats {
		if c.Kind == domain.ChatGroup && c.Name != "" {
			if jid, err := types.ParseJID(c.ChatID); err == nil {
				d.groups.Store(jid, groupName{name: c.Name, at: time.Now()})
			}
		}
	}
	listener.Chats(chats)
}

// readChats is the groups the number is in and the people among its
// contacts: groups first, then people, each by name. A person is a contact the
// phone saved (a name of their own, or a business's), never someone only seen
// in a group with the name they gave themselves, and never the number itself.
func readChats(ctx context.Context, client *whatsmeow.Client) ([]domain.KnownChat, error) {
	groups, err := client.GetJoinedGroups(ctx)
	if err != nil {
		return nil, fmt.Errorf("joined groups: %w", err)
	}
	contacts, err := client.Store.Contacts.GetAllContacts(ctx)
	if err != nil {
		return nil, fmt.Errorf("contacts: %w", err)
	}
	self := selfOf(client)
	chats := make([]domain.KnownChat, 0, len(groups)+len(contacts))
	for _, g := range groups {
		if g == nil {
			continue
		}
		chats = append(chats, domain.KnownChat{ChatID: g.JID.ToNonAD().String(), Kind: domain.ChatGroup, Name: g.Name})
	}
	var people []domain.KnownChat
	for jid, contact := range contacts {
		jid = jid.ToNonAD()
		if jid.Server != types.DefaultUserServer || jid == self.phone {
			continue
		}
		name := firstName(contact.FullName, contact.FirstName, contact.BusinessName)
		if name == "" {
			continue
		}
		people = append(people, domain.KnownChat{ChatID: jid.String(), Kind: domain.ChatDirect, Name: name})
	}
	byName := func(a, b domain.KnownChat) int {
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return strings.Compare(a.ChatID, b.ChatID)
	}
	slices.SortFunc(chats, byName)
	slices.SortFunc(people, byName)
	return append(chats, people...), nil
}

func firstName(names ...string) string {
	for _, name := range names {
		if name = strings.TrimSpace(name); name != "" {
			return name
		}
	}
	return ""
}

// clientNames reads names off the client's store and, for groups, WhatsApp.
type clientNames struct {
	d      *Device
	client *whatsmeow.Client
}

func (n clientNames) chatName(chat types.JID) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	chat = chat.ToNonAD()
	if chat.Server == types.GroupServer {
		if cached, ok := n.d.groups.Load(chat); ok {
			if g := cached.(groupName); time.Since(g.at) < groupNameTTL {
				return g.name
			}
		}
		info, err := n.client.GetGroupInfo(ctx, chat)
		if err != nil || info == nil {
			return ""
		}
		n.d.groups.Store(chat, groupName{name: info.Name, at: time.Now()})
		return info.Name
	}
	contact, err := n.client.Store.Contacts.GetContact(ctx, chat)
	if err != nil || !contact.Found {
		return ""
	}
	for _, name := range []string{contact.FullName, contact.FirstName, contact.BusinessName, contact.PushName} {
		if name != "" {
			return name
		}
	}
	return ""
}
