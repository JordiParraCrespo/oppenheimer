package claude

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// askUserQuestion is the tool Claude Code asks a person a question with.
const askUserQuestion = "AskUserQuestion"

// questionsOpenMax bounds the calls a watch keeps open at once: the agent
// waits on one, so more than a few is a transcript of calls whose results
// this never saw, and the oldest is the one to forget.
const questionsOpenMax = 8

// questionsReadMax bounds one read, so a long history is read in parts.
const questionsReadMax = 4 << 20

// questionWatch is one conversation's read position and the AskUserQuestion
// calls it has seen with no result yet, oldest first.
type questionWatch struct {
	path    string
	offset  int64
	partial []byte
	open    []domain.Decision
}

// questions is each conversation's watch, asked from the poll loop.
type questions struct {
	mu      sync.Mutex
	watches map[string]*questionWatch
}

// OpenQuestion implements chat.QuestionReader.
func (c Conversations) OpenQuestion(conversation string) (domain.Decision, bool) {
	return c.questions.open(conversation, c.path(conversation))
}

// open is the latest AskUserQuestion call in the conversation, whose file is
// at path, whose result is not in the transcript yet. Each call reads only
// what the CLI appended since the last one, so asking on every poll costs a
// stat once the history has been read.
func (q *questions) open(conversation, path string) (domain.Decision, bool) {
	q.mu.Lock()
	defer q.mu.Unlock()
	watch := q.watches[conversation]
	if watch == nil {
		watch = &questionWatch{}
		q.watches[conversation] = watch
	}
	watch.read(path)
	if len(watch.open) == 0 {
		return domain.Decision{}, false
	}
	return watch.open[len(watch.open)-1], true
}

// read takes in every line appended to path since the last read. A new file,
// or one that shrank, is read again from its start.
func (w *questionWatch) read(path string) {
	if path == "" {
		return
	}
	info, err := os.Stat(path)
	if err != nil {
		return
	}
	if path != w.path || info.Size() < w.offset {
		*w = questionWatch{path: path}
	}
	if info.Size() == w.offset {
		return
	}
	file, err := os.Open(path) //nolint:gosec // a conversation file found under Claude Code's own folder, its name checked by chat.ConversationPattern
	if err != nil {
		return
	}
	defer func() { _ = file.Close() }()
	if _, err := file.Seek(w.offset, io.SeekStart); err != nil {
		return
	}
	for {
		chunk, err := io.ReadAll(io.LimitReader(file, questionsReadMax))
		if err != nil && !errors.Is(err, io.EOF) {
			return
		}
		if len(chunk) == 0 {
			return
		}
		w.offset += int64(len(chunk))
		data := append(append([]byte(nil), w.partial...), chunk...)
		end := bytes.LastIndexByte(data, '\n')
		if end < 0 {
			w.partial = data
			continue
		}
		w.partial = append([]byte(nil), data[end+1:]...)
		for _, line := range bytes.Split(data[:end], []byte{'\n'}) {
			w.line(line)
		}
	}
}

// line opens a question for an AskUserQuestion call and closes the one a
// tool result answers.
func (w *questionWatch) line(line []byte) {
	if !bytes.Contains(line, []byte(`"tool_`)) {
		return
	}
	var in chatLine
	if json.Unmarshal(line, &in) != nil || in.Message == nil {
		return
	}
	var blocks []contentBlock
	if json.Unmarshal(in.Message.Content, &blocks) != nil {
		return
	}
	for _, block := range blocks {
		switch {
		case block.Type == "tool_use" && block.Name == askUserQuestion && in.Type == "assistant":
			if decision, ok := domain.QuestionDecision(block.ID, block.Input); ok {
				w.close(block.ID)
				w.open = append(w.open, decision)
				if len(w.open) > questionsOpenMax {
					w.open = w.open[1:]
				}
			}
		case block.Type == "tool_result" && block.ToolUseID != "":
			w.close(block.ToolUseID)
		}
	}
}

func (w *questionWatch) close(id string) {
	for i, decision := range w.open {
		if decision.ID == id {
			w.open = append(w.open[:i], w.open[i+1:]...)
			return
		}
	}
}
