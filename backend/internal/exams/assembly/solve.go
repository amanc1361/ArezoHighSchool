// Package assembly allocates all quota rows together and keeps shared references
// atomic. It never reads private answers and never mutates a saved exam.
package assembly

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"math/rand"
	"sort"
)

var Invalid = errors.New("invalid assembly")

type Selection struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
}
type Candidate struct {
	Selection
	Course     string
	Topic      string
	Skill      string
	Difficulty string
	Kind       string
	Image      bool
	Points100  int
	Group      string
}
type Filter struct {
	Course     string `json:"courseId"`
	Topic      string `json:"topicId"`
	Skill      string `json:"skill"`
	Difficulty string `json:"difficulty"`
	Kind       string `json:"kind"`
	Image      *bool  `json:"hasImage,omitempty"`
}
type Quota struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Count  int    `json:"count"`
	Filter Filter `json:"filter"`
}
type Request struct {
	Mode           string      `json:"mode"`
	Fixed          []Selection `json:"fixed"`
	Quotas         []Quota     `json:"quotas"`
	KeepReferences bool        `json:"keepReferences"`
	Seed           string      `json:"seed"`
}
type Row struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Needed    int    `json:"needed"`
	Available int    `json:"available"`
	Assigned  int    `json:"assigned"`
	Missing   int    `json:"missing"`
}
type Result struct {
	Questions  []Selection `json:"questions"`
	Rows       []Row       `json:"rows"`
	Feasible   bool        `json:"feasible"`
	Limited    bool        `json:"limited"`
	Seed       string      `json:"seed"`
	Points100  int         `json:"points100"`
	Images     int         `json:"images"`
	FixedCount int         `json:"fixedCount"`
}

func matches(c Candidate, f Filter) bool {
	return (f.Course == "" || c.Course == f.Course) && (f.Topic == "" || c.Topic == f.Topic) && (f.Skill == "" || c.Skill == f.Skill) && (f.Difficulty == "" || c.Difficulty == f.Difficulty) && (f.Kind == "" || c.Kind == f.Kind) && (f.Image == nil || c.Image == *f.Image)
}
func Valid(r Request) bool {
	if r.Mode != "manual" && r.Mode != "random" && r.Mode != "mixed" || len(r.Fixed) > 200 || len(r.Quotas) > 20 || len(r.Seed) > 128 {
		return false
	}
	if r.Mode == "manual" && len(r.Quotas) > 0 || r.Mode == "random" && len(r.Fixed) > 0 || r.Mode != "manual" && len(r.Quotas) == 0 {
		return false
	}
	n := len(r.Fixed)
	seen := map[string]bool{}
	for _, q := range r.Quotas {
		if q.ID == "" || len(q.ID) > 100 || seen[q.ID] || len(q.Title) > 200 || q.Count < 1 || q.Count > 200 || len(q.Filter.Skill) > 300 {
			return false
		}
		seen[q.ID] = true
		n += q.Count
	}
	return n <= 200
}
func Solve(pool []Candidate, r Request) (Result, error) {
	return SolveContext(context.Background(), pool, r)
}
func SolveContext(ctx context.Context, pool []Candidate, r Request) (Result, error) {
	out := Result{Questions: []Selection{}, Rows: []Row{}, Seed: r.Seed}
	if !Valid(r) || len(pool) > 5000 {
		return out, Invalid
	}
	hash := sha256.Sum256([]byte(r.Seed))
	rng := rand.New(rand.NewSource(int64(binary.LittleEndian.Uint64(hash[:8]))))
	pool = append([]Candidate(nil), pool...)
	sort.Slice(pool, func(i, j int) bool { return pool[i].ID < pool[j].ID })
	rng.Shuffle(len(pool), func(i, j int) { pool[i], pool[j] = pool[j], pool[i] })
	byID := map[string]int{}
	groups := map[string][]int{}
	for i, c := range pool {
		if c.ID == "" || c.Version < 1 {
			return out, Invalid
		}
		if _, ok := byID[c.ID]; ok {
			return out, Invalid
		}
		byID[c.ID] = i
		if c.Group != "" {
			groups[c.Group] = append(groups[c.Group], i)
		}
	}
	fixed := map[int]bool{}
	fixedOrder := []int{}
	for _, f := range r.Fixed {
		i, ok := byID[f.ID]
		if !ok || pool[i].Version != f.Version || fixed[i] {
			return out, Invalid
		}
		fixed[i] = true
		fixedOrder = append(fixedOrder, i)
	}
	if r.KeepReferences {
		for _, i := range append([]int(nil), fixedOrder...) {
			for _, j := range groups[pool[i].Group] {
				if !fixed[j] {
					fixed[j] = true
					fixedOrder = append(fixedOrder, j)
				}
			}
		}
	}
	// Keep every reference contiguous even when two manually selected members were apart.
	ordered := []int{}
	used := map[int]bool{}
	for _, i := range fixedOrder {
		if used[i] {
			continue
		}
		ordered = append(ordered, i)
		used[i] = true
		if r.KeepReferences && pool[i].Group != "" {
			for _, j := range fixedOrder {
				if !used[j] && pool[j].Group == pool[i].Group {
					ordered = append(ordered, j)
					used[j] = true
				}
			}
		}
	}
	fixedOrder = ordered
	out.FixedCount = len(fixedOrder)
	if len(fixedOrder) > 200 {
		return out, Invalid
	}
	slots := []int{}
	for i, q := range r.Quotas {
		out.Rows = append(out.Rows, Row{ID: q.ID, Title: q.Title, Needed: q.Count})
		for j := 0; j < q.Count; j++ {
			slots = append(slots, i)
		}
	}
	if len(slots)+len(fixedOrder) > 200 {
		return out, Invalid
	}
	edges := make([][]int, len(pool))
	for i, c := range pool {
		if fixed[i] {
			continue
		}
		for k, q := range r.Quotas {
			if matches(c, q.Filter) {
				out.Rows[k].Available++
				for s, v := range slots {
					if v == k {
						edges[i] = append(edges[i], s)
					}
				}
			}
		}
	}
	work := 0
	workLimited := false
	// Bipartite augmenting paths can move an earlier broad match to a later slot.
	// Required members are matched first and remain matched while paths reroute.
	match := func(force, exclude map[int]bool) ([]int, int, bool) {
		owners := make([]int, len(slots))
		for i := range owners {
			owners[i] = -1
		}
		var visit func(int, []bool) bool
		visit = func(i int, seen []bool) bool {
			for _, s := range edges[i] {
				work++
				if work > 8000000 || (work%1024 == 0 && ctx.Err() != nil) {
					workLimited = true
					return false
				}
				if seen[s] {
					continue
				}
				seen[s] = true
				if owners[s] < 0 || visit(owners[s], seen) {
					owners[s] = i
					return true
				}
			}
			return false
		}
		count := 0
		for i := range pool {
			if force[i] {
				if exclude[i] || fixed[i] || !visit(i, make([]bool, len(slots))) {
					return owners, count, false
				}
				count++
			}
		}
		for i := range pool {
			if count == len(slots) {
				break
			}
			if !force[i] && !exclude[i] && !fixed[i] && visit(i, make([]bool, len(slots))) {
				count++
			}
		}
		return owners, count, true
	}
	best := make([]int, len(slots))
	for i := range best {
		best[i] = -1
	}
	bestCount := 0
	nodes := 0
	limit := false
	clone := func(m map[int]bool) map[int]bool {
		n := map[int]bool{}
		for k, v := range m {
			n[k] = v
		}
		return n
	}
	var search func(map[int]bool, map[int]bool) bool
	search = func(force, exclude map[int]bool) bool {
		nodes++
		if nodes > 4096 {
			limit = true
			return false
		}
		owners, count, ok := match(force, exclude)
		if workLimited {
			limit = true
			return false
		}
		if !ok || count < bestCount {
			return false
		}
		chosen := map[int]bool{}
		for _, i := range owners {
			if i >= 0 {
				chosen[i] = true
			}
		}
		partial := ""
		if r.KeepReferences {
			for _, i := range owners {
				if i < 0 || pool[i].Group == "" {
					continue
				}
				g := pool[i].Group
				for _, j := range groups[g] {
					if !chosen[j] && !fixed[j] {
						partial = g
						break
					}
				}
				if partial != "" {
					break
				}
			}
		}
		if partial == "" {
			if count >= bestCount {
				bestCount = count
				copy(best, owners)
			}
			return count == len(slots)
		}
		inc, exc := clone(force), clone(exclude)
		for _, i := range groups[partial] {
			inc[i] = true
			exc[i] = true
		}
		if search(inc, exclude) {
			return true
		}
		if limit {
			return false
		}
		return search(force, exc)
	}
	out.Feasible = search(map[int]bool{}, map[int]bool{})
	out.Limited = limit && !out.Feasible
	selected := append([]int(nil), fixedOrder...)
	for s, i := range best {
		if i >= 0 {
			out.Rows[slots[s]].Assigned++
			selected = append(selected, i)
		}
	}
	// Random allocation order follows quota rows, with reference members adjacent.
	used = map[int]bool{}
	for _, i := range selected {
		if used[i] {
			continue
		}
		emit := []int{i}
		if r.KeepReferences && pool[i].Group != "" {
			for _, j := range selected {
				if j != i && pool[j].Group == pool[i].Group {
					emit = append(emit, j)
				}
			}
		}
		for _, j := range emit {
			if used[j] {
				continue
			}
			used[j] = true
			out.Questions = append(out.Questions, pool[j].Selection)
			out.Points100 += pool[j].Points100
			if pool[j].Image {
				out.Images++
			}
		}
	}
	for i := range out.Rows {
		out.Rows[i].Missing = out.Rows[i].Needed - out.Rows[i].Assigned
	}
	return out, nil
}
