package classroom

import (
	"context"
	"errors"
	"testing"
)

func TestInvalidRegisterBatchDoesNotReachRepository(t *testing.T) {
	id := "00000000-0000-0000-0000-000000000001"
	mark := ReviewMark{ActivityID: id, AccountID: 1, Status: "scored"}
	for _, cmd := range []BatchReviewCommand{
		{RequestID: id, Action: "grade"},
		{RequestID: id, Action: "delete", Marks: []ReviewMark{mark}},
		{RequestID: id, Action: "release", Marks: []ReviewMark{mark}},
		{RequestID: id, Action: "grade", Marks: []ReviewMark{mark, mark}},
		{RequestID: id, Action: "grade", Marks: []ReviewMark{{ActivityID: id, AccountID: 1, Status: "exempt", Score: 1}}},
		{RequestID: id, Action: "grade", Marks: []ReviewMark{{ActivityID: id, AccountID: 1, Status: "scored", Score: -1}}},
	} {
		if _, err := (Service{}).BatchReview(context.Background(), nil, "school", id, cmd); !errors.Is(err, Invalid) {
			t.Fatal(cmd, err)
		}
	}
}
