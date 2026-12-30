package questiontype

import "encoding/json"

type ChoiceBody struct {
	Options    []Option `json:"options"`
	FixedOrder bool     `json:"fixedOrder"`
}
type ChoiceKey struct {
	Correct     []string `json:"correct"`
	Explanation string   `json:"explanation,omitempty"`
}
type ChoiceAnswer struct {
	Selected []string `json:"selected"`
}
type choice struct {
	body     ChoiceBody
	key      ChoiceKey
	multiple bool
	points   int
	allowed  map[string]bool
}

func parseChoice(s Spec, multiple bool) (definition, error) {
	d := &choice{multiple: multiple, points: s.Points100}
	if decode(s.Body, &d.body) != nil || decode(s.Key, &d.key) != nil {
		return nil, Invalid
	}
	var err error
	d.allowed, err = optionIDs(d.body.Options, 2, 8)
	if err != nil || len(d.key.Correct) == 0 || (!multiple && len(d.key.Correct) != 1) || !selected(d.key.Correct, d.allowed) {
		return nil, Invalid
	}
	return d, nil
}
func (d *choice) public() any { b := d.body; b.Options = append([]Option(nil), b.Options...); return b }
func (d *choice) grade(raw json.RawMessage) (Result, error) {
	var a ChoiceAnswer
	if decode(raw, &a) != nil || (!d.multiple && len(a.Selected) > 1) || !selected(a.Selected, d.allowed) {
		return Result{}, Invalid
	}
	if len(a.Selected) != len(d.key.Correct) {
		return scored(0), nil
	}
	correct := map[string]bool{}
	for _, v := range d.key.Correct {
		correct[v] = true
	}
	for _, v := range a.Selected {
		if !correct[v] {
			return scored(0), nil
		}
	}
	return scored(d.points), nil
}
