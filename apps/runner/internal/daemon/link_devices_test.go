package daemon

import (
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
)

func TestDeviceScreenWidthReadsTheVariable(t *testing.T) {
	for _, tc := range []struct {
		spec string
		want int
	}{{"", layout.DefaultDeviceScreenWidth}, {" 600 ", 600}, {"FULL", 0}} {
		if got, err := layout.DeviceScreenWidth(tc.spec); err != nil || got != tc.want {
			t.Errorf("%q: %d, %v; want %d", tc.spec, got, err, tc.want)
		}
	}
	for _, spec := range []string{"wide", "40", "100000", "-1"} {
		if _, err := layout.DeviceScreenWidth(spec); err == nil {
			t.Errorf("%q was taken as a width", spec)
		}
	}
}
