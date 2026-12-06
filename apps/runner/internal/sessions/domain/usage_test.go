package domain

import (
	"encoding/json"
	"fmt"
	"testing"
)

// A report too large for one event is split across several, each within the
// payload cap and the schema's caps on its lists, losing no bucket.
// Regression: a long session's report refused by the control plane whole.
func TestUsageReportsSplitUnderThePayloadCapAndLoseNothing(t *testing.T) {
	var totals UsageTotals
	for i := range 150 {
		totals.Tokens = append(totals.Tokens, UsageTokens{
			Source: fmt.Sprintf("%064d", i), Hour: int64(i) * 3600, Model: "claude-opus-5-5",
			Messages: 12, InputTokens: 1_000_000, OutputTokens: 1_000_000, CacheReadTokens: 1_000_000_000, CacheWriteTokens: 1_000_000,
		})
		totals.Tools = append(totals.Tools, UsageTool{Source: fmt.Sprintf("%064d", i), Hour: int64(i) * 3600, Tool: "mcp__github__get_pull_request", Calls: 99})
	}
	totals.Limits = []UsageLimit{{Window: UsageWindowSevenDay, UsedPercent: 41, ObservedAt: 1}}

	reports := UsageReports(totals)
	tokens, tools, limits := 0, 0, 0
	for _, report := range reports {
		encoded, err := json.Marshal(report)
		if err != nil {
			t.Fatal(err)
		}
		if len(encoded) > UsageReportBytes {
			t.Fatalf("a report of %d bytes, over %d", len(encoded), UsageReportBytes)
		}
		if len(report.Tokens) > UsageTokensMax || len(report.Tools) > UsageToolsMax || len(report.Limits) > UsageLimitsMax {
			t.Fatalf("a report over the schema's caps: %d tokens, %d tools", len(report.Tokens), len(report.Tools))
		}
		tokens, tools, limits = tokens+len(report.Tokens), tools+len(report.Tools), limits+len(report.Limits)
	}
	if tokens != 150 || tools != 150 || limits != 1 {
		t.Fatalf("reported %d token buckets, %d tool buckets, %d limits; want 150, 150, 1", tokens, tools, limits)
	}
}
