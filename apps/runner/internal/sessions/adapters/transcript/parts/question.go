package parts

import (
	"encoding/json"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// questionTool is the call that asks the person something, in the shape
// OpenCode gave it.
const questionTool = "question"

// asks is whether part is a question the console answers.
func (f *follower) asks(part Part) bool {
	return f.questions != "" && part.Tool == questionTool
}

// questionsOf is what a `question` call asks. It says a question takes several
// answers with `multiple`, or as the console does (ZCode).
func questionsOf(input json.RawMessage) []chat.Question {
	var asked struct {
		Questions []struct {
			chat.Question
			Multiple bool `json:"multiple"`
		} `json:"questions"`
	}
	_ = json.Unmarshal(input, &asked)
	questions := make([]chat.Question, len(asked.Questions))
	for n, one := range asked.Questions {
		questions[n] = one.Question
		questions[n].MultiSelect = one.Multiple || one.MultiSelect
	}
	return questions
}

// answersOf is what a `question` was answered with. Its metadata has it by the
// question's place; the output words it for the model in quotes, which a quote
// in a question or an answer breaks.
func answersOf(input json.RawMessage, metadata *Metadata) (string, bool) {
	var given [][]string
	if metadata == nil || json.Unmarshal(metadata.Answers, &given) != nil {
		return "", false
	}
	answers := map[string]string{}
	for n, question := range questionsOf(input) {
		if n < len(given) && len(given[n]) > 0 {
			answers[question.Question] = strings.Join(given[n], ", ")
		}
	}
	return chat.AnswersText(answers)
}
