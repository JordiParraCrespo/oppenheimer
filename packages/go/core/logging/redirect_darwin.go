package logging

import (
	"os"
	"syscall"
)

// redirect makes stream write to file, keeping its descriptor's number.
func redirect(stream, file *os.File) error {
	return syscall.Dup2(int(file.Fd()), int(stream.Fd()))
}
