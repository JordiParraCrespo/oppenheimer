package antigravity

import (
	"regexp"
	"strconv"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	// questionTool is the call that asks the person something, whose step agy
	// writes before it draws the question.
	questionTool = "ask_question"
	// skipped is what agy answers a question with when the person left it.
	skipped = "User Skipped"
)

// answerLine is one answer in a question's result, by its question's place
// (`A1: Euro, Yen`).
var answerLine = regexp.MustCompile(`(?m)^A(\d+): (.*)$`)

// questionsOf is what an `ask_question` asks, whose options are bare words.
func questionsOf(args map[string]any) []chat.Question {
	asked, _ := args["questions"].([]any)
	questions := make([]chat.Question, 0, len(asked))
	for _, raw := range asked {
		one, _ := raw.(map[string]any)
		words, _ := one["question"].(string)
		several, _ := one["is_multi_select"].(bool)
		options, _ := one["options"].([]any)
		question := chat.Question{Question: words, MultiSelect: several, Options: make([]chat.QuestionOption, 0, len(options))}
		for _, option := range options {
			if label, ok := option.(string); ok {
				question.Options = append(question.Options, chat.QuestionOption{Label: label})
			}
		}
		questions = append(questions, question)
	}
	return questions
}

// questionUse is a question for the console to answer.
func questionUse(args map[string]any) (string, map[string]any) {
	return chat.QuestionTool, chat.QuestionInput(string(domain.AgentAntigravity), questionsOf(args))
}

// answersOf is a question's result by its questions' words; false when the
// person skipped them all.
func answersOf(questions []chat.Question, result string) (string, bool) {
	answers := map[string]string{}
	for _, line := range answerLine.FindAllStringSubmatch(result, -1) {
		place, err := strconv.Atoi(line[1])
		if err != nil || place < 1 || place > len(questions) || line[2] == skipped {
			continue
		}
		answers[questions[place-1].Question] = line[2]
	}
	return chat.AnswersText(answers)
}
