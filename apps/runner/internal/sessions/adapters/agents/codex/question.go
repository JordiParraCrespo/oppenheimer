package codex

import (
	"encoding/json"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	// questionTool is the call that asks the person something, which Codex
	// writes to the rollout before it draws the question.
	questionTool = "request_user_input"
	// noneOfThese is the row Codex adds after a question's options, and
	// notePrefix what starts the note typed on a row (0.180.0).
	noneOfThese = "None of the above"
	notePrefix  = "user_note: "
	// abortedByUser is what a call the person stopped answers.
	abortedByUser = "aborted by user"
)

// question is one question of a call, with the id its answer comes under.
type question struct {
	ID string `json:"id"`
	chat.Question
}

// ask is a question put to the person, for the console to answer. Its
// questions are remembered: the answers name each by its id alone.
func (c *chatReader) ask(id, at, callID, arguments string) [][]byte {
	var asked struct {
		Questions []question `json:"questions"`
	}
	_ = json.Unmarshal([]byte(arguments), &asked)
	questions := make([]chat.Question, len(asked.Questions))
	for n, one := range asked.Questions {
		questions[n] = one.Question
	}
	c.asked[callID] = asked.Questions
	return c.use(id, at, callID, []chat.ToolUse{
		{Name: chat.QuestionTool, Input: chat.QuestionInput(string(domain.AgentCodex), questions)},
	})
}

// answered is the output of a call that asked something, by its questions'
// words, and whether the person dismissed them instead (Escape, which stops
// the turn); neither for any other call, and for a question Codex never put
// to them ("unavailable in Default mode").
func (c *chatReader) answered(callID, output string) (string, bool) {
	questions, ok := c.asked[callID]
	delete(c.asked, callID)
	var given struct {
		Answers map[string]struct {
			Answers []string `json:"answers"`
		} `json:"answers"`
	}
	if !ok {
		return "", false
	}
	// The answers first: one of them can say the words of a dismissal.
	if json.Unmarshal([]byte(output), &given) != nil {
		if strings.Contains(output, abortedByUser) {
			return output, true
		}
		return "", false
	}
	answers := map[string]string{}
	for _, one := range questions {
		if said := answerText(given.Answers[one.ID].Answers); said != "" {
			answers[one.Question.Question] = said
		}
	}
	said, _ := chat.AnswersText(answers)
	return said, false
}

// answerText is the row picked and the note typed on it, or the note alone
// where the row only says that none fits.
func answerText(rows []string) string {
	noted := len(rows) > 0 && strings.HasPrefix(rows[len(rows)-1], notePrefix)
	said := make([]string, 0, len(rows))
	for _, row := range rows {
		if noted && row == noneOfThese {
			continue
		}
		said = append(said, strings.TrimPrefix(row, notePrefix))
	}
	return strings.Join(said, ", ")
}
