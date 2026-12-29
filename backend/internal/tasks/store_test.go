package tasks

import (
	"errors"
	"strings"
	"testing"

	"arezo/internal/access"
)

func TestPlanMoveApprovalWorkflow(t *testing.T) {
	owner := account{ID: 1}
	approver := account{ID: 2}
	manager := account{ID: 3, Manager: true}
	important := currentTask{status: "doing", priority: "important", ownerID: 1, approverID: 2, hasApprover: true}
	urgentNoApprover := currentTask{status: "doing", priority: "urgent", ownerID: 1}
	normal := currentTask{status: "doing", priority: "normal", ownerID: 1, approverID: 2, hasApprover: true}
	inReview := currentTask{status: "review", priority: "urgent", ownerID: 1, approverID: 2, hasApprover: true}

	cases := []struct {
		name      string
		cur       currentTask
		requested string
		reason    string
		actor     account
		status    string
		notify    string
		err       error
	}{
		{"important owner done goes to review", important, "done", "", owner, "review", "task.review", nil},
		{"urgent without approver owner done goes to review", urgentNoApprover, "done", "", owner, "review", "task.review", nil},
		{"important approver done directly", important, "done", "", approver, "done", "", nil},
		{"important manager done directly", important, "done", "", manager, "done", "", nil},
		{"normal owner done directly", normal, "done", "", owner, "done", "", nil},
		{"explicit review notifies", normal, "review", "", owner, "review", "task.review", nil},
		{"approver approves review", inReview, "done", "", approver, "done", "task.approved", nil},
		{"manager approves review", inReview, "done", "", manager, "done", "task.approved", nil},
		{"owner cannot approve own review", inReview, "done", "", owner, "", "", access.Denied},
		{"approver returns with reason", inReview, "doing", "ناقص است", approver, "doing", "task.returned", nil},
		{"return without reason rejected", inReview, "doing", "  ", approver, "", "", Invalid},
		{"owner cannot return review", inReview, "doing", "دلیل", owner, "", "", access.Denied},
		{"same status is a no-op", inReview, "review", "", owner, "review", "", nil},
		{"unknown status rejected", normal, "blocked", "", owner, "", "", Invalid},
	}
	for _, c := range cases {
		plan, err := planMove(c.cur, c.requested, c.reason, c.actor)
		if !errors.Is(err, c.err) {
			t.Errorf("%s: err=%v want %v", c.name, err, c.err)
			continue
		}
		if err == nil && (plan.status != c.status || plan.notify != c.notify) {
			t.Errorf("%s: plan=%+v want status=%s notify=%s", c.name, plan, c.status, c.notify)
		}
	}

	plan, err := planMove(inReview, "doing", "  نیاز به اصلاح  ", approver)
	if err != nil || plan.returnReason != "نیاز به اصلاح" {
		t.Errorf("return reason not stored trimmed: %+v err=%v", plan, err)
	}
	returned := currentTask{status: "doing", priority: "urgent", ownerID: 1, approverID: 2, hasApprover: true, returnReason: "نیاز به اصلاح"}
	plan, err = planMove(returned, "done", "", owner)
	if err != nil || plan.status != "review" || plan.returnReason != "" {
		t.Errorf("resubmit should clear return reason: %+v err=%v", plan, err)
	}
}

func TestNormalizeDefinition(t *testing.T) {
	base := Change{Title: " کار ", Owner: "1", Due: "2027-01-10"}
	d, err := normalizeDefinition(base)
	if err != nil || d.priority != "normal" || d.title != "کار" || len(d.collaborators) != 0 || d.checklistSet {
		t.Fatalf("defaults: %+v err=%v", d, err)
	}

	full := base
	full.Priority, full.Category, full.StartDate, full.DueTime = "urgent", "اداری", "2027-01-01", "09:30"
	full.Collaborators = []string{"2", "2", "1", "3"} // dupe + owner dropped
	full.Approver = "4"
	full.Checklist = []ChecklistItem{{ID: "a", Title: " گام ", Done: true}, {Title: "گام دوم"}}
	d, err = normalizeDefinition(full)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(d.collaborators, ",") != "2,3" || !d.checklistSet || d.checklist[0].Title != "گام" {
		t.Fatalf("normalized: %+v", d)
	}

	legacy := base
	legacy.Helper = "7"
	d, err = normalizeDefinition(legacy)
	if err != nil || strings.Join(d.collaborators, ",") != "7" {
		t.Fatalf("legacy helper: %+v err=%v", d, err)
	}

	bad := []Change{}
	mutate := func(f func(*Change)) {
		c := base
		f(&c)
		bad = append(bad, c)
	}
	mutate(func(c *Change) { c.Priority = "high" })
	mutate(func(c *Change) { c.Category = strings.Repeat("ا", 61) })
	mutate(func(c *Change) { c.StartDate = "2027-01-11" }) // after due
	mutate(func(c *Change) { c.StartDate = "10/01/2027" })
	mutate(func(c *Change) { c.DueTime = "24:00" })
	mutate(func(c *Change) { c.DueTime = "9:30" })
	mutate(func(c *Change) { c.Approver = "x" })
	mutate(func(c *Change) { c.Collaborators = []string{"x"} })
	mutate(func(c *Change) {
		c.Collaborators = make([]string, 21)
		for i := range c.Collaborators {
			c.Collaborators[i] = string(rune('1'+i%9)) + string(rune('0'+i/9)) + "0"
		}
	})
	mutate(func(c *Change) { c.Checklist = []ChecklistItem{{ID: "a", Title: "x"}, {ID: "a", Title: "y"}} })
	mutate(func(c *Change) { c.Checklist = []ChecklistItem{{ID: "bad id!", Title: "x"}} })
	mutate(func(c *Change) { c.Checklist = []ChecklistItem{{Title: strings.Repeat("ا", 161)}} })
	mutate(func(c *Change) {
		c.Checklist = make([]ChecklistItem, 51)
		for i := range c.Checklist {
			c.Checklist[i].Title = "x"
		}
	})
	for i, c := range bad {
		if _, err := normalizeDefinition(c); !errors.Is(err, Invalid) {
			t.Errorf("bad case %d accepted: %+v", i, c)
		}
	}
}

func TestProgressPercent(t *testing.T) {
	cases := []struct {
		clDone, clTotal, kidDone, kidTotal int
		status                             string
		want                               int
	}{
		{1, 3, 0, 0, "doing", 33},
		{2, 3, 0, 0, "doing", 67},
		{0, 0, 1, 4, "doing", 25},
		{0, 0, 0, 0, "todo", 0},
		{0, 0, 0, 0, "doing", 50},
		{0, 0, 0, 0, "review", 90},
		{0, 0, 0, 0, "done", 100},
		{3, 3, 0, 2, "doing", 100}, // checklist wins over children
	}
	for _, c := range cases {
		if got := progressPercent(c.clDone, c.clTotal, c.kidDone, c.kidTotal, c.status); got != c.want {
			t.Errorf("progressPercent(%d,%d,%d,%d,%s)=%d want %d",
				c.clDone, c.clTotal, c.kidDone, c.kidTotal, c.status, got, c.want)
		}
	}
}
