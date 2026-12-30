package transcript

import (
	"bytes"
	"errors"
	"io"
	"os"
)

// linesBack walks a file's lines from an offset to its start, the last one
// first, reading a followReadMax at a time and nothing twice.
type linesBack struct {
	file *os.File
	// held is the bytes from from to the line last given, which are read and
	// not given yet.
	held []byte
	from int64
	// searched is how much of the end of held has no line start in it.
	searched int
	// tooLong is whether held is the start of a line whose end was let go.
	tooLong bool
}

// turnsBack walks a file's lines as linesBack does, and tells those that open
// a turn: of several openings in a row, the first.
type turnsBack struct {
	*linesBack
	opens func(line []byte) bool
	// ahead is the line before the one last given, read to tell it, and ok
	// whether there is one.
	ahead turnLine
	ok    bool
	begun bool
}

// turnLine is a line and whether it opens a turn.
type turnLine struct {
	line
	opens bool
}

func openTurnsBack(path string, end int64, opens func(line []byte) bool) (*turnsBack, error) {
	back, err := openLinesBack(path, end)
	if err != nil {
		return nil, err
	}
	return &turnsBack{linesBack: back, opens: opens}, nil
}

// Next is linesBack's.
func (b *turnsBack) Next() (turnLine, bool, error) {
	if !b.begun {
		b.begun = true
		if err := b.read(); err != nil {
			return turnLine{}, false, err
		}
	}
	got, ok := b.ahead, b.ok
	if !ok {
		return turnLine{}, false, nil
	}
	if err := b.read(); err != nil {
		return turnLine{}, false, err
	}
	got.opens = got.opens && (!b.ok || !b.ahead.opens)
	return got, true, nil
}

func (b *turnsBack) read() error {
	got, ok, err := b.linesBack.Next()
	b.ahead, b.ok = turnLine{line: got, opens: ok && b.opens(got.text)}, ok
	return err
}

// line is one line of a file, without its end, and where it starts. One longer
// than lineReadMax has no text.
type line struct {
	at   int64
	text []byte
}

func openLinesBack(path string, end int64) (*linesBack, error) {
	file, err := os.Open(path) //nolint:gosec // the followed conversation's own file, found by the source's finder
	if err != nil {
		return nil, err
	}
	return &linesBack{file: file, from: end}, nil
}

func (l *linesBack) Close() { _ = l.file.Close() }

// Next is the line before the last one given, or before the offset the walk
// started from; false at the file's start.
func (l *linesBack) Next() (line, bool, error) {
	for {
		// The newline that ends the line itself is not where it starts.
		body := l.held
		if !l.tooLong {
			body = bytes.TrimSuffix(l.held, []byte{'\n'})
		}
		if at := bytes.LastIndexByte(body[:max(0, len(body)-l.searched)], '\n') + 1; at > 0 || l.from == 0 {
			if len(l.held) == 0 {
				return line{}, false, nil
			}
			got := line{at: l.from + int64(at)}
			if !l.tooLong {
				got.text = bytes.TrimSuffix(body[at:], []byte{'\r'})
			}
			l.held, l.searched, l.tooLong = l.held[:at], 0, false
			return got, true, nil
		}
		l.searched = len(body)
		if l.searched >= lineReadMax {
			l.held, l.searched, l.tooLong = nil, 0, true
		}
		if err := l.read(); err != nil {
			return line{}, false, err
		}
	}
}

// read puts what is before held in front of it.
func (l *linesBack) read() error {
	from := max(0, l.from-followReadMax)
	data := make([]byte, l.from-from, int(l.from-from)+len(l.held))
	if _, err := l.file.ReadAt(data, from); err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	l.held, l.from = append(data, l.held...), from
	return nil
}
