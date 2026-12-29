package examschedule

import "testing"

func TestValidate(t *testing.T) {
	valid := Input{Term: "first", Subject: "ریاضی", ClassLabel: "دهم شبکه", ExamDate: "2027-01-10", StartMinute: 480, Duration: 90}
	if err := valid.validate(); err != nil {
		t.Fatalf("valid input rejected: %v", err)
	}
	for name, mutate := range map[string]func(*Input){
		"term":     func(p *Input) { p.Term = "third" },
		"subject":  func(p *Input) { p.Subject = "  " },
		"class":    func(p *Input) { p.ClassLabel = "" },
		"date":     func(p *Input) { p.ExamDate = "1405/10/20" },
		"start":    func(p *Input) { p.StartMinute = 1440 },
		"duration": func(p *Input) { p.Duration = 0 },
		"overrun":  func(p *Input) { p.StartMinute, p.Duration = 1400, 60 },
	} {
		p := valid
		mutate(&p)
		if err := p.validate(); err == nil {
			t.Errorf("%s: invalid input accepted", name)
		}
	}
}
