package chat

// MessageCount is what a session's totals hold of one message, whose figures
// are given again, and may grow, while it is written.
type MessageCount struct {
	key   TokenKey
	usage Usage
}

// CountMessage counts a message seen for the first time, with no tokens yet.
func CountMessage(key TokenKey, into Tally) *MessageCount {
	into.AddTokens(key, 1, 0, 0, 0, 0)
	return &MessageCount{key: key}
}

// Raise adds what the message's figures hold beyond the largest seen of each.
func (m *MessageCount) Raise(usage Usage, into Tally) {
	next := Usage{
		InputTokens:              max(m.usage.InputTokens, usage.InputTokens),
		OutputTokens:             max(m.usage.OutputTokens, usage.OutputTokens),
		CacheReadInputTokens:     max(m.usage.CacheReadInputTokens, usage.CacheReadInputTokens),
		CacheCreationInputTokens: max(m.usage.CacheCreationInputTokens, usage.CacheCreationInputTokens),
	}
	into.AddTokens(m.key, 0,
		next.InputTokens-m.usage.InputTokens,
		next.OutputTokens-m.usage.OutputTokens,
		next.CacheReadInputTokens-m.usage.CacheReadInputTokens,
		next.CacheCreationInputTokens-m.usage.CacheCreationInputTokens)
	m.usage = next
}
