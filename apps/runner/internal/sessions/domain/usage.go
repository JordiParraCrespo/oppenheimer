package domain

import "encoding/json"

// UsageReportBytes is the most one usage report's payload is made to hold,
// under the link's cap on an event's payload (8 KiB) with room to spare.
const UsageReportBytes = 7 << 10

// UsageTotals is what a session's agent has done so far, by bucket: the
// running totals a UsageReportedPayload carries.
type UsageTotals struct {
	Tokens []UsageTokens
	Tools  []UsageTool
	Limits []UsageLimit
	// Counting is the way Tokens and Tools were counted, as
	// UsageReportedPayload carries it; 0 for the first.
	Counting int64
}

// UsageSent is what was last reported of each of a session's buckets, so a
// pass reports only the ones that moved.
type UsageSent struct {
	tokens map[usageTokensKey]UsageTokens
	tools  map[usageToolKey]UsageTool
	limits map[string]int64
}

type usageTokensKey struct {
	source string
	hour   int64
	model  string
}

type usageToolKey struct {
	source string
	hour   int64
	tool   string
}

// NewUsageSent is a session nothing has been reported of yet.
func NewUsageSent() *UsageSent {
	return &UsageSent{tokens: map[usageTokensKey]UsageTokens{}, tools: map[usageToolKey]UsageTool{}, limits: map[string]int64{}}
}

// Changed is the buckets of totals that differ from what was sent, and the
// limit readings newer than the last one sent.
func (s *UsageSent) Changed(totals UsageTotals) UsageTotals {
	out := UsageTotals{Counting: totals.Counting}
	for _, bucket := range totals.Tokens {
		if sent, ok := s.tokens[usageTokensKey{bucket.Source, bucket.Hour, bucket.Model}]; !ok || sent != bucket {
			out.Tokens = append(out.Tokens, bucket)
		}
	}
	for _, bucket := range totals.Tools {
		if sent, ok := s.tools[usageToolKey{bucket.Source, bucket.Hour, bucket.Tool}]; !ok || !sameTool(sent, bucket) {
			out.Tools = append(out.Tools, bucket)
		}
	}
	for _, limit := range totals.Limits {
		if limit.ObservedAt > s.limits[limit.Window] {
			out.Limits = append(out.Limits, limit)
		}
	}
	return out
}

// Sent records that payload reached the control plane.
func (s *UsageSent) Sent(payload UsageReportedPayload) {
	for _, bucket := range payload.Tokens {
		s.tokens[usageTokensKey{bucket.Source, bucket.Hour, bucket.Model}] = bucket
	}
	for _, bucket := range payload.Tools {
		s.tools[usageToolKey{bucket.Source, bucket.Hour, bucket.Tool}] = bucket
	}
	for _, limit := range payload.Limits {
		s.limits[limit.Window] = max(s.limits[limit.Window], limit.ObservedAt)
	}
}

func sameTool(a, b UsageTool) bool {
	if a.Source != b.Source || a.Hour != b.Hour || a.Tool != b.Tool || a.Calls != b.Calls {
		return false
	}
	if a.Errors == nil || b.Errors == nil {
		return a.Errors == b.Errors
	}
	return *a.Errors == *b.Errors
}

// Empty is whether totals hold nothing to report.
func (t UsageTotals) Empty() bool {
	return len(t.Tokens) == 0 && len(t.Tools) == 0 && len(t.Limits) == 0
}

// UsageReports splits totals into payloads that each fit UsageReportBytes
// and the schema's caps on each list. A bucket too large to fit any payload
// on its own (it cannot be, by the caps on its strings) is left out.
func UsageReports(totals UsageTotals) []UsageReportedPayload {
	var (
		out     []UsageReportedPayload
		current = UsageReportedPayload{Counting: totals.Counting}
		size    = emptyReportBytes
	)
	flush := func() {
		if len(current.Tokens)+len(current.Tools)+len(current.Limits) > 0 {
			out = append(out, current)
		}
		current, size = UsageReportedPayload{Counting: totals.Counting}, emptyReportBytes
	}
	add := func(item any, full bool, put func()) {
		encoded, err := json.Marshal(item)
		if err != nil || emptyReportBytes+len(encoded)+1 > UsageReportBytes {
			return
		}
		if full || size+len(encoded)+1 > UsageReportBytes {
			flush()
		}
		put()
		size += len(encoded) + 1
	}
	for _, limit := range totals.Limits {
		add(limit, len(current.Limits) >= UsageLimitsMax, func() { current.Limits = append(current.Limits, limit) })
	}
	for _, bucket := range totals.Tokens {
		add(bucket, len(current.Tokens) >= UsageTokensMax, func() { current.Tokens = append(current.Tokens, bucket) })
	}
	for _, bucket := range totals.Tools {
		add(bucket, len(current.Tools) >= UsageToolsMax, func() { current.Tools = append(current.Tools, bucket) })
	}
	flush()
	return out
}

// emptyReportBytes is a payload with its three lists, nothing in them, and
// the widest counting the schema allows.
const emptyReportBytes = len(`{"counting":32767,"tokens":[],"tools":[],"limits":[]}`)
