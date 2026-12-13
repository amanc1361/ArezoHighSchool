package tuition

import "testing"

func TestFinancialCommands(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	valid := Command{RequestID: id, Enrollment: id, Action: "issue", Amount: 1200, Discount: 200, Installments: []Installment{{"2026-02-01", 500}, {"2026-03-01", 500}}}
	pay := Command{RequestID: id, Enrollment: id, Revision: 1, Action: "pay", Amount: 650, Method: "cash"}
	reverse := Command{RequestID: id, Enrollment: id, Revision: 2, Action: "reverse", Original: "1", Reason: "خطای ثبت"}
	for _, c := range []Command{valid, pay, reverse} {
		if !c.valid() {
			t.Errorf("valid %s rejected", c.Action)
		}
	}
	checkInvalid := func(name string, c Command) {
		t.Helper()
		if c.valid() {
			t.Errorf("accepted %s", name)
		}
	}
	checkInvalid("missing request id", Command{Action: "pay", Amount: 10, Method: "cash"})
	valid.Discount = 0
	checkInvalid("mismatched total", valid)
	valid.Discount = 200
	valid.Installments = []Installment{{"2026-02-30", 1000}}
	checkInvalid("invalid date", valid)
	valid.Installments = []Installment{{"2026-02-01", 500}, {"2026-02-01", 500}}
	checkInvalid("duplicate due date", valid)
	pay.Amount = 1
	checkInvalid("fractional toman", pay)
	pay.Amount = maxAmount + 10
	checkInvalid("amount above limit", pay)
	reverse.Amount = 100
	checkInvalid("partial reversal", reverse)
	reverse.Amount = 0
	reverse.Reason = ""
	checkInvalid("missing reversal reason", reverse)
}
