package system

import (
	"testing"
	"time"
)

func TestMeminfoBytes(t *testing.T) {
	meminfo := "MemTotal:       32768000 kB\nMemFree:         1000000 kB\nMemAvailable:   20000000 kB\n"
	if got := meminfoBytes(meminfo, "MemTotal"); got != 32768000*1024 {
		t.Fatalf("MemTotal = %d", got)
	}
	if got := meminfoBytes(meminfo, "MemAvailable"); got != 20000000*1024 {
		t.Fatalf("MemAvailable = %d", got)
	}
	if got := meminfoBytes(meminfo, "SwapTotal"); got != 0 {
		t.Fatalf("a missing field reads as unknown, got %d", got)
	}
}

func TestBootTime(t *testing.T) {
	booted, ok := bootTime("cpu  1 2 3\nbtime 1727000000\nprocesses 42\n")
	if !ok || !booted.Equal(time.Unix(1727000000, 0)) {
		t.Fatalf("BootTime = %v, %v", booted, ok)
	}
	if _, ok := bootTime("cpu 1 2 3\n"); ok {
		t.Fatal("no btime line is unknown, not the epoch")
	}
}

// The kernel names its boot, and the same one each time it is asked.
func TestBootID(t *testing.T) {
	first := BootID(t.Context())
	if len(first) != 36 || BootID(t.Context()) != first {
		t.Fatalf("BootID = %q, then %q", first, BootID(t.Context()))
	}
}
