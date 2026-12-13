package attendance

import (
	"context"
	"errors"
	"testing"
)

func TestInvalidCommandsDoNotReachRepository(t *testing.T) {
	s := Service{}
	id := "00000000-0000-0000-0000-000000000001"
	cases := []Command{
		{RequestID: id, Action: "assign"},
		{RequestID: id, Action: "assign", LeadID: id, Marks: []Mark{{AccountID: 1, Status: "present"}}},
		{RequestID: id, Action: "save", LeadID: id, Marks: []Mark{{AccountID: 1, Status: "present"}}},
		{RequestID: id, Action: "save", Marks: []Mark{{AccountID: 1, Status: "late", LateMinutes: 0}}},
		{RequestID: id, Action: "save", Marks: []Mark{{AccountID: 1, Status: "present", LateMinutes: 2}}},
		{RequestID: id, Action: "save", Marks: []Mark{{AccountID: 1, Status: "present"}, {AccountID: 1, Status: "absent"}}},
		{RequestID: id, Action: "save"},
		{RequestID: id, Action: "finalize", Outcome: "held"},
		{RequestID: id, Action: "reopen", Reason: "reason", Outcome: "held"},
		{RequestID: id, Action: "finalize", Outcome: "held", Reason: "reason", Marks: []Mark{{AccountID: 1, Status: "present"}}},
	}
	for _, cmd := range cases {
		if _, e := s.Apply(context.Background(), nil, "school", id, cmd); !errors.Is(e, Invalid) {
			t.Fatal(cmd, e)
		}
	}
}
