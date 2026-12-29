package chat

import "time"

// HourOf is the start of the hour a line's timestamp falls in, or of the
// current hour when the line has none it can read.
func HourOf(at string) int64 {
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		t = time.Now()
	}
	return HourAt(t)
}

// HourAt is the start of the hour t falls in.
func HourAt(t time.Time) int64 { return t.Unix() / 3600 * 3600 }
