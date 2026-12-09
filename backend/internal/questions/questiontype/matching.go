package questiontype

import "encoding/json"

type MatchItem struct {
	ID        string `json:"id"`
	Text      string `json:"text"`
	Points100 int    `json:"points100"`
}
type MatchBody struct {
	Left  []MatchItem `json:"left"`
	Right []Option    `json:"right"`
}
type MatchKey struct {
	Pairs map[string]string `json:"pairs"`
}
type MatchAnswer struct {
	Pairs map[string]string `json:"pairs"`
}
type matching struct {
	body   MatchBody
	key    MatchKey
	right  map[string]bool
	points map[string]int
}

func parseMatching(s Spec) (definition, error) {
	d := &matching{points: map[string]int{}}
	if decode(s.Body, &d.body) != nil || decode(s.Key, &d.key) != nil {
		return nil, Invalid
	}
	var err error
	d.right, err = optionIDs(d.body.Right, 2, 30)
	if err != nil || len(d.body.Left) < 2 || len(d.body.Left) > 30 || len(d.key.Pairs) != len(d.body.Left) {
		return nil, Invalid
	}
	total := 0
	used := map[string]bool{}
	for _, p := range d.body.Left {
		v := d.key.Pairs[p.ID]
		if !id(p.ID) || !text(p.Text, 4000) || p.Points100 < 1 || p.Points100 > 100000 || d.points[p.ID] != 0 || !d.right[v] || used[v] {
			return nil, Invalid
		}
		d.points[p.ID] = p.Points100
		used[v] = true
		total += p.Points100
	}
	if total != s.Points100 {
		return nil, Invalid
	}
	return d, nil
}
func (d *matching) public() any {
	b := d.body
	b.Left = append([]MatchItem(nil), b.Left...)
	b.Right = append([]Option(nil), b.Right...)
	return b
}
func (d *matching) grade(raw json.RawMessage) (Result, error) {
	var a MatchAnswer
	if decode(raw, &a) != nil {
		return Result{}, Invalid
	}
	score := 0
	used := map[string]bool{}
	for k, v := range a.Pairs {
		p, ok := d.points[k]
		if !ok || !d.right[v] || used[v] {
			return Result{}, Invalid
		}
		used[v] = true
		if d.key.Pairs[k] == v {
			score += p
		}
	}
	return scored(score), nil
}
