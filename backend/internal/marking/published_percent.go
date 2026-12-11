package marking

import "encoding/json"

// ValidatedPublishedPercent shares the full frozen-form validation used by
// psychometrics and group comparison; missing scores never become zero.
func ValidatedPublishedPercent(expectedRaw, snapshotsRaw, itemsRaw []byte, total, points int64) (float64, bool) {
	var expected, snapshots []psychometricQuestion
	var items []publishedItemScore
	if json.Unmarshal(expectedRaw, &expected) != nil || json.Unmarshal(snapshotsRaw, &snapshots) != nil || json.Unmarshal(itemsRaw, &items) != nil {
		return 0, false
	}
	if _, ok := completeScoreVector(expected, snapshots, items, total, points); !ok {
		return 0, false
	}
	return 100 * float64(total) / float64(points), true
}
