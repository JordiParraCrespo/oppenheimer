package chat

import (
	"encoding/json"
)

// QuestionTool is the name of a question the console draws a picker for. The
// console answers it in the agent's terminal, with the keys of the dialog the
// call names (`dialog`, the console's `questionPickerOf`): Claude Code's, when
// it names none.
const QuestionTool = "AskUserQuestion"

// Question is one question of a call, as the console reads it.
type Question struct {
	Header      string           `json:"header,omitempty"`
	Question    string           `json:"question"`
	MultiSelect bool             `json:"multiSelect"`
	Options     []QuestionOption `json:"options"`
}

// QuestionOption is one answer a question offers.
type QuestionOption struct {
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
}

// QuestionInput is the input of a question asked in agent's dialog.
func QuestionInput(agent string, questions []Question) map[string]any {
	return map[string]any{"dialog": agent, "questions": questions}
}

// AnswersText is the result of a question answered, by each question's words,
// as the console reads one off data: `{"answers":{"<question>":"<answer>"}}`.
// False when nothing was answered.
func AnswersText(answers map[string]string) (string, bool) {
	if len(answers) == 0 {
		return "", false
	}
	text, err := json.Marshal(map[string]any{"answers": answers})
	return string(text), err == nil
}
