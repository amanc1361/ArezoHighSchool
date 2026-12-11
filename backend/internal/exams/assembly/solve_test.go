package assembly

import (
	"context"
	"fmt"
	"math/rand"
	"reflect"
	"testing"
)

func c(id, kind, group string) Candidate {
	return Candidate{Selection: Selection{id, 1}, Kind: kind, Group: group, Points100: 100}
}
func TestOverlappingAndFixed(t *testing.T) {
	pool := []Candidate{c("a", "a", ""), c("b", "b", "")}
	r := Request{Mode: "random", Seed: "stable", Quotas: []Quota{{ID: "broad", Count: 1}, {ID: "narrow", Count: 1, Filter: Filter{Kind: "a"}}}}
	out, e := Solve(pool, r)
	if e != nil || !out.Feasible || len(out.Questions) != 2 {
		t.Fatal(out, e)
	}
	again, _ := Solve(pool, r)
	if !reflect.DeepEqual(out, again) {
		t.Fatal("unstable seed")
	}
	r.Mode = "mixed"
	r.Fixed = []Selection{{"a", 1}}
	r.Quotas = []Quota{{ID: "remaining", Count: 2}}
	out, e = Solve(pool, r)
	if e != nil || out.Feasible || out.FixedCount != 1 || out.Rows[0].Missing != 1 {
		t.Fatal(out, e)
	}
}
func TestReferenceAtomicity(t *testing.T) {
	pool := []Candidate{c("a", "a", "g"), c("b", "b", "g"), c("c", "a", "")}
	r := Request{Mode: "random", KeepReferences: true, Quotas: []Quota{{ID: "a", Count: 1, Filter: Filter{Kind: "a"}}, {ID: "b", Count: 1, Filter: Filter{Kind: "b"}}}}
	out, e := Solve(pool, r)
	if e != nil || !out.Feasible || len(out.Questions) != 2 {
		t.Fatal(out, e)
	}
	r.Quotas = []Quota{{ID: "b", Count: 1, Filter: Filter{Kind: "b"}}}
	out, e = Solve(pool, r)
	if e != nil || out.Feasible || len(out.Questions) != 0 {
		t.Fatal("partial group", out, e)
	}
	r.Mode = "manual"
	r.Quotas = nil
	r.Fixed = []Selection{{"b", 1}}
	out, e = Solve(pool, r)
	if e != nil || !out.Feasible || out.FixedCount != 2 || out.Questions[0].ID != "b" {
		t.Fatal(out, e)
	}
}
func TestThirtyQuestionBlueprint(t *testing.T) {
	pool := []Candidate{}
	for k := 0; k < 4; k++ {
		for j := 0; j < 20; j++ {
			pool = append(pool, c(fmt.Sprint(k, "-", j), fmt.Sprint(k), ""))
		}
	}
	r := Request{Mode: "random"}
	for k, n := range []int{5, 10, 10, 5} {
		r.Quotas = append(r.Quotas, Quota{ID: fmt.Sprint(k), Count: n, Filter: Filter{Kind: fmt.Sprint(k)}})
	}
	out, e := Solve(pool, r)
	if e != nil || !out.Feasible || len(out.Questions) != 30 || out.Points100 != 3000 {
		t.Fatal(out, e)
	}
}
func TestGroupedBanksAgainstExhaustiveSearch(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	for trial := 0; trial < 150; trial++ {
		pool := []Candidate{}
		for i := 0; i < 7; i++ {
			g := ""
			if i < 4 {
				g = fmt.Sprint(i / 2)
			}
			pool = append(pool, c(fmt.Sprint(i), fmt.Sprint(rng.Intn(2)), g))
		}
		r := Request{Mode: "random", KeepReferences: true, Seed: fmt.Sprint(trial), Quotas: []Quota{{ID: "one", Count: 1 + rng.Intn(3), Filter: Filter{Kind: "0"}}, {ID: "two", Count: 1 + rng.Intn(3)}}}
		want := 0
		for mask := 0; mask < 1<<len(pool); mask++ {
			valid := true
			for i := 0; i < 4; i += 2 {
				if (mask>>i)&1 != (mask>>(i+1))&1 {
					valid = false
				}
			}
			if !valid {
				continue
			}
			n, zeros := 0, 0
			for i, c := range pool {
				if mask&(1<<i) != 0 {
					n++
					if c.Kind == "0" {
						zeros++
					}
				}
			}
			if n > r.Quotas[0].Count+r.Quotas[1].Count || n-min(zeros, r.Quotas[0].Count) > r.Quotas[1].Count {
				continue
			}
			want = max(want, n)
		}
		got, e := Solve(pool, r)
		if e != nil || got.Limited {
			t.Fatal(e, got)
		}
		n := 0
		for _, row := range got.Rows {
			n += row.Assigned
		}
		if n != want {
			t.Fatalf("trial %d got %d want %d", trial, n, want)
		}
	}
}

func TestCancelledSearchIsNotReportedAsDefiniteShortage(t *testing.T) {
	pool := []Candidate{}
	for i := 0; i < 5000; i++ {
		pool = append(pool, c(fmt.Sprint(i), "a", ""))
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	out, e := SolveContext(ctx, pool, Request{Mode: "random", Quotas: []Quota{{ID: "broad", Count: 200}}})
	if e != nil || !out.Limited || out.Feasible {
		t.Fatal(out, e)
	}
}
