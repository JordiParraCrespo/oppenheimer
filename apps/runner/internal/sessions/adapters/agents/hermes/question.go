package hermes

import (
	"encoding/json"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// questionCall is Hermes' tool that asks the person something
// (`tools/clarify_tool.py`).
const questionCall = "clarify"

// maxChoices is how many of a question's choices Hermes shows, and numbers.
const maxChoices = 4

// questionInput is what a `clarify` asks as the console asks it. False, which
// leaves it to the terminal, when one of its questions offers no choices: its
// answer is typed in the prompt, which the console's picker has no key for.
func questionInput(args map[string]any) (map[string]any, bool) {
	raw, _ := json.Marshal(args)
	var asked struct {
		Questions []struct {
			Question    string   `json:"question"`
			Choices     []string `json:"choices"`
			MultiSelect bool     `json:"multi_select"`
		} `json:"questions"`
	}
	if json.Unmarshal(raw, &asked) != nil || len(asked.Questions) == 0 {
		return nil, false
	}
	questions := make([]chat.Question, 0, len(asked.Questions))
	for _, one := range asked.Questions {
		question := chat.Question{Question: strings.TrimSpace(one.Question), MultiSelect: one.MultiSelect}
		for _, choice := range one.Choices {
			// Hermes drops a blank one before it numbers them.
			if label := strings.TrimSpace(choice); label != "" && len(question.Options) < maxChoices {
				question.Options = append(question.Options, chat.QuestionOption{Label: label})
			}
		}
		if len(question.Options) == 0 {
			return nil, false
		}
		questions = append(questions, question)
	}
	return chat.QuestionInput("hermes", questions), true
}

// answersOf is what the person answered a `clarify` with. A question of one
// choice has the answer's words, one of several a list of them. False when none
// was answered: dismissed, or left until it timed out.
func answersOf(reply string) (string, bool) {
	var said struct {
		Responses []struct {
			Question string `json:"question"`
			Status   string `json:"status"`
			Response any    `json:"user_response"`
		} `json:"responses"`
	}
	if json.Unmarshal([]byte(reply), &said) != nil {
		return "", false
	}
	answers := map[string]string{}
	for _, one := range said.Responses {
		if one.Status != "answered" {
			continue
		}
		switch response := one.Response.(type) {
		case string:
			answers[one.Question] = response
		case []any:
			picked := make([]string, 0, len(response))
			for _, pick := range response {
				if words, ok := pick.(string); ok {
					picked = append(picked, words)
				}
			}
			answers[one.Question] = strings.Join(picked, ", ")
		}
	}
	return chat.AnswersText(answers)
}

// dismissed is whether the person closed a `clarify` without an answer, which
// stops the turn.
func dismissed(reply string) bool {
	var said struct {
		Outcome string `json:"outcome"`
	}
	return json.Unmarshal([]byte(reply), &said) == nil && said.Outcome == "cancelled"
}
