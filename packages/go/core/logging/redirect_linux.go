package logging

import (
	"os"
	"syscall"
)

// redirect makes stream write to file, keeping its descriptor's number. Dup3,
// because linux/arm64 has no dup2.
func redirect(stream, file *os.File) error {
	return syscall.Dup3(int(file.Fd()), int(stream.Fd()), 0)
}
