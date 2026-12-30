//go:build unix && !darwin

package jobproc

func bootTime() string { return "" }
