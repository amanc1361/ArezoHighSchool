package marking

import (
	"math/big"
	"reflect"
	"testing"
)

func TestSharedRanksExactCompetitionAndNegative(t *testing.T) {
	// The first two share a ratio; two other ratios round to the same display
	// percentage but remain distinct. Competition ranking must skip tied places.
	scores := []*big.Rat{big.NewRat(0, 100), big.NewRat(-20, 100), big.NewRat(100, 100), big.NewRat(200, 200), big.NewRat(999999, 1000000), big.NewRat(999998, 1000000), big.NewRat(110, 100)}
	got := sharedRankTiers(scores)
	ranks, counts := []int{}, []int{}
	for _, r := range got {
		ranks = append(ranks, r.Rank)
		counts = append(counts, r.Count)
	}
	if !reflect.DeepEqual(ranks, []int{1, 2, 4, 5, 6, 7}) || !reflect.DeepEqual(counts, []int{1, 2, 1, 1, 1, 1}) {
		t.Fatal(got)
	}
	if got[0].Percent != 110 || got[4].Percent != 0 || got[5].Percent != -20 {
		t.Fatal(got)
	}
	if len(sharedRankTiers(nil)) != 0 {
		t.Fatal("empty")
	}
	tied := sharedRankTiers([]*big.Rat{big.NewRat(0, 1), big.NewRat(0, 2)})
	if len(tied) != 1 || tied[0].Rank != 1 || tied[0].Count != 2 {
		t.Fatal(tied)
	}
}
