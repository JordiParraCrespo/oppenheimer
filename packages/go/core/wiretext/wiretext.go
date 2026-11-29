// Package wiretext measures and cuts text the way a JavaScript schema on the
// other end of the wire counts it: in UTF-16 code units (a string's length),
// so an emoji is two and a text cut here is never refused there. A cut never
// splits a character.
package wiretext

import "strings"

// Len is s's length in UTF-16 code units.
func Len(s string) int {
	units := 0
	for _, r := range s {
		units++
		if r >= 0x10000 {
			units++
		}
	}
	return units
}

// Fit cuts s to at most n UTF-16 code units, on a character boundary.
func Fit(s string, n int) string {
	units := 0
	for i, r := range s {
		width := 1
		if r >= 0x10000 {
			width = 2
		}
		if units+width > n {
			return s[:i]
		}
		units += width
	}
	return s
}

// Cut fits text to max UTF-16 code units, ending a cut one with mark. Invalid
// UTF-8 is replaced first, so what goes out is valid on the wire.
func Cut(text string, max int, mark string) string {
	text = strings.ToValidUTF8(text, "�")
	if Len(text) <= max {
		return text
	}
	return Fit(text, max-Len(mark)) + mark
}
