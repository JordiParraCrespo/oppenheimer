package domain

import "time"

// IdentitiesKept is how many numbers' last identity change the device keeps
// and sends: the protocol's WHATSAPP_IDENTITIES_MAX.
const IdentitiesKept = 200

// IdentityChange is a number whose WhatsApp moved to another phone (a new
// phone, or its SIM in someone else's), and when WhatsApp said so. The
// control plane holds the owner's messages while their number's last change
// is newer than their confirmation (answering-on-telegram-and-whatsapp.md
// §7.5). A linked desktop is not one.
type IdentityChange struct {
	Phone string
	At    time.Time
}
