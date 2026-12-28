package domain

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// A Decision is what a session's agent waits on the person for: an
// AskUserQuestion call its transcript holds with no result yet,
// or the permission dialog on its screen. The types and bounds are generated
// from the shared schema (session_decision.gen.go); this file builds them.

// QuestionDecision is the decision an AskUserQuestion tool call asks, from
// the call's id and its input (`{questions: [{header, question, multiSelect,
// options: [{label, description}]}]}`), cut to the schema's bounds. A question
// with no text or no option is left out, and a call left with none is no
// decision.
func QuestionDecision(id string, input []byte) (Decision, bool) {
	var in struct {
		Questions []struct {
			Header      string `json:"header"`
			Question    string `json:"question"`
			MultiSelect bool   `json:"multiSelect"`
			Options     []struct {
				Label       string `json:"label"`
				Description string `json:"description"`
			} `json:"options"`
		} `json:"questions"`
	}
	if id == "" || len(id) > DecisionIDMax || json.Unmarshal(input, &in) != nil {
		return Decision{}, false
	}
	decision := Decision{Kind: DecisionQuestionKind, ID: id}
	for _, q := range in.Questions {
		if len(decision.Questions) == DecisionQuestionsMax {
			break
		}
		text := clip(strings.TrimSpace(q.Question), DecisionQuestionMax)
		if text == "" {
			continue
		}
		question := DecisionQuestion{
			Header: optional(clip(strings.TrimSpace(q.Header), DecisionHeaderMax)), Question: text,
			MultiSelect: q.MultiSelect, Options: []DecisionQuestionOption{},
		}
		for _, o := range q.Options {
			if len(question.Options) == DecisionQuestionOptionsMax {
				break
			}
			label := clip(strings.TrimSpace(o.Label), DecisionLabelMax)
			if label == "" {
				continue
			}
			question.Options = append(question.Options, DecisionQuestionOption{
				Label: label, Description: optional(clip(strings.TrimSpace(o.Description), DecisionDescriptionMax)),
			})
		}
		if len(question.Options) > 0 {
			decision.Questions = append(decision.Questions, question)
		}
	}
	return decision, len(decision.Questions) > 0
}

// Shrink makes a decision smaller for a payload it does not fit, one step at
// a time, and reports whether there was anything left to cut: a question's
// descriptions go first, then its text past half the bound, then the
// permission dialog's detail past a few lines.
func (d Decision) Shrink() (Decision, bool) {
	out := d
	out.Questions = make([]DecisionQuestion, len(d.Questions))
	cut := false
	for i, q := range d.Questions {
		q.Options = append([]DecisionQuestionOption(nil), q.Options...)
		for j := range q.Options {
			if q.Options[j].Description != nil {
				q.Options[j].Description, cut = nil, true
			}
		}
		out.Questions[i] = q
	}
	if cut {
		return out, true
	}
	for i := range out.Questions {
		if short := clip(out.Questions[i].Question, DecisionQuestionMax/2); short != out.Questions[i].Question {
			out.Questions[i].Question, cut = short, true
		}
	}
	if d.Detail != nil {
		if short := clip(*d.Detail, DecisionDetailMax/4); short != *d.Detail {
			out.Detail, cut = &short, true
		}
	}
	if len(d.Questions) == 0 {
		out.Questions = nil
	}
	return out, cut
}

// permissionLines is how much of the bottom of the screen a permission dialog
// is looked for in, and permissionDetailLines how many lines above its
// question are kept as what it asks about.
const (
	permissionLines       = 40
	permissionDetailLines = 12
)

var (
	// permissionOption is a numbered option, the cursor already stripped.
	permissionOption = regexp.MustCompile(`^(\d)[.)]\s+(\S.*)$`)
	// cursorMark is what Claude Code draws before the option under the cursor.
	cursorMark = regexp.MustCompile(`^[❯›>▶➤]\s*`)
	// dottedRule is the line Claude Code draws over and under a command or a
	// diff, which bounds nothing: the dialog's heading is above it.
	dottedRule = regexp.MustCompile(`^\s*[╌┄┈]{8,}\s*$`)
)

// PermissionDecision reads Claude Code's permission dialog off the bottom of
// a screen: a title (its question, "Do you want to proceed?"), what it asks
// about above it (a command, a file), and its numbered options (`❯ 1. Yes`,
// `2. Yes, and don't ask again for …`, `3. No, and tell Claude what to do
// differently (esc)`). A box's borders and the cursor are not part of any of
// them. Fewer than two options, numbered from 1 in order, is no dialog. The
// id is a hash of what the dialog says, so it keeps its id while it is on the
// screen and the next dialog gets another. commands are those the agent's own
// transcript says it asked to run and got no result for: the one on the screen
// is told as it was written there, which a pane's wrapped rows do not say.
func PermissionDecision(body string, commands ...string) (Decision, bool) {
	lines := strings.Split(strings.TrimRight(body, "\n "), "\n")
	if len(lines) > permissionLines {
		lines = lines[len(lines)-permissionLines:]
	}
	cleaned := make([]string, len(lines))
	rules := make([]bool, len(lines))
	for i, line := range lines {
		cleaned[i], rules[i] = cleanDialogLine(line)
	}

	first := -1
	for i := len(cleaned) - 1; i >= 0; i-- {
		if n, _, ok := dialogOption(cleaned[i]); ok && n == 1 {
			first = i
			break
		}
	}
	if first < 0 {
		return Decision{}, false
	}
	options := dialogOptions(cleaned[first:])
	if len(options) < 2 || len(options) > DecisionPermissionOptionsMax {
		return Decision{}, false
	}

	titleAt := first - 1
	for titleAt >= 0 && cleaned[titleAt] == "" && !rules[titleAt] {
		titleAt--
	}
	if titleAt < 0 || rules[titleAt] {
		return Decision{}, false
	}
	title := clip(cleaned[titleAt], DecisionTitleMax)

	detail := dialogDetail(lines, cleaned, rules, titleAt, commands)
	text := clip(strings.TrimSpace(strings.Join(detail, "\n")), DecisionDetailMax)

	decision := Decision{Kind: DecisionPermissionKind, Title: title, Detail: optional(text)}
	hash := sha256.New()
	hash.Write([]byte(title + "\x00" + text))
	for _, label := range options {
		decision.Options = append(decision.Options, DecisionPermissionOption{Label: label})
		hash.Write([]byte("\x00" + label))
	}
	decision.ID = "perm-" + hex.EncodeToString(hash.Sum(nil))[:24]
	return decision, true
}

// dialogDetail is what a dialog asks about: the lines over its question, up to
// the rule or the gap that starts it. Claude Code draws a command between two
// dotted rules, which bound nothing: the dialog's heading is over them. A
// detail whose top was not reached, or whose command cannot be told for sure,
// starts with an ellipsis.
func dialogDetail(lines, cleaned []string, rules []bool, titleAt int, commands []string) []string {
	var detail []string
	whole := true
	i := titleAt - 1
	for ; i >= 0 && !rules[i]; i-- {
		if dottedRule.MatchString(lines[i]) {
			open := i - 1
			for open >= 0 && !dottedRule.MatchString(lines[open]) {
				open--
			}
			block := cleaned[open+1 : i]
			if strings.HasSuffix(cleaned[titleAt], "proceed?") {
				read, sure := commandLines(lines[open+1:i], commands)
				block, whole = read, whole && sure
			}
			detail = append(append([]string{}, block...), detail...)
			if open < 0 {
				whole = false
				break
			}
			i = open
			continue
		}
		if cleaned[i] == "" && i > 0 && cleaned[i-1] == "" && !dottedRule.MatchString(lines[i-1]) {
			break
		}
		detail = append([]string{cleaned[i]}, detail...)
	}
	if over := len(detail) - permissionDetailLines; over > 0 {
		detail, whole = detail[over:], false
	}
	if !whole {
		detail = append([]string{ellipsis}, detail...)
	}
	return detail
}

// commandLines is the command drawn on rows, as it was written: the one of
// commands that reads the same but for its spaces, which are all that wrapping
// changes. With none, or two that differ, the rows have to do. Claude Code
// draws `│` before each row of a command of several lines or with a word longer
// than a row, and then the screen does not say which rows were one line: not
// sure. Without it they are one line, wrapped at the spaces the rows start with.
func commandLines(rows, commands []string) (lines []string, sure bool) {
	var texts []string
	oneLine := true
	for i, row := range rows {
		text := strings.TrimPrefix(strings.TrimRight(row, " "), " ")
		marked, ok := strings.CutPrefix(text, "│")
		if ok {
			text = strings.TrimPrefix(marked, " ")
		}
		if ok || i > 0 && !strings.HasPrefix(text, " ") {
			oneLine = false
		}
		texts = append(texts, text)
	}
	drawn := withoutSpaces(strings.Join(texts, ""))
	written := ""
	for _, command := range commands {
		if withoutSpaces(command) != drawn || command == written {
			continue
		}
		if written != "" {
			return texts, false
		}
		written = command
	}
	switch {
	case written != "":
		return strings.Split(written, "\n"), true
	case oneLine:
		return []string{strings.Join(texts, "")}, true
	default:
		return texts, len(texts) == 1
	}
}

func withoutSpaces(text string) string {
	return strings.Join(strings.Fields(text), "")
}

// dialogOptions reads the options from the line holding option 1: each next
// number in turn, a line of a label that wrapped joined to it, and the block
// ending at a blank line or at the first line after the last option (the
// dialog's footer, "Esc to cancel").
func dialogOptions(lines []string) []string {
	end := len(lines)
	for i, line := range lines {
		if line == "" {
			end = i
			break
		}
	}
	block := lines[:end]
	last := 0
	for i, line := range block {
		if _, _, ok := dialogOption(line); ok {
			last = i
		}
	}
	var options []string
	for _, line := range block[:last+1] {
		n, label, ok := dialogOption(line)
		switch {
		case ok && n == len(options)+1:
			options = append(options, label)
		case ok:
			return options
		case len(options) > 0:
			options[len(options)-1] += " " + line
		}
	}
	for i := range options {
		options[i] = clip(options[i], DecisionLabelMax)
	}
	return options
}

func dialogOption(line string) (int, string, bool) {
	match := permissionOption.FindStringSubmatch(cursorMark.ReplaceAllString(line, ""))
	if match == nil {
		return 0, "", false
	}
	return int(match[1][0] - '0'), strings.TrimSpace(match[2]), true
}

// cleanDialogLine is a screen line without a box's borders and padding, and
// whether it was a rule (a line across the dialog, its box's top or bottom,
// which bounds it). A box's sides alone are an empty line, not a rule.
func cleanDialogLine(line string) (string, bool) {
	isBox := func(r rune) bool { return r >= 0x2500 && r <= 0x257F }
	trimmed := strings.TrimSpace(line)
	text := strings.TrimSpace(strings.TrimFunc(trimmed, func(r rune) bool { return isBox(r) || r == ' ' }))
	return text, text == "" && strings.ContainsAny(trimmed, "─━═╭╮╰╯┌┐└┘")
}

// optional is nil for "", the absent text the schema reads as null.
func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// ellipsis ends a text clip cut, so a cut label never reads as whole: "…
// for commands in /home/runne" said something the dialog did not.
const ellipsis = "…"

// clip cuts s to at most max bytes without splitting a rune, the last of them
// an ellipsis when anything was cut.
func clip(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return wiretext.FitBytes(s, max-len(ellipsis)) + ellipsis
}
