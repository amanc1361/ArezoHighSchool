// Package authlimit provides persistent, database-backed rate limiting for
// authentication endpoints (password login and one-time codes).
//
// Counters live in the auth_rate_limits table (migration 073) so lockouts
// survive API restarts. Keys are stored only as SHA-256 hashes: the table
// never holds raw account identifiers, mobile numbers, or IP addresses.
//
// A Rule counts events (failed logins, failed code confirmations, code
// requests) inside a sliding window anchored at the first event. Reaching
// the limit locks the bucket for the lock duration; events arriving while
// locked are rejected by Check and do not extend the lock.
package authlimit

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"time"
)

// Querier is satisfied by both *sql.DB and *sql.Tx.
type Querier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

// Bucket identifies one counter, e.g. {Scope: "login-account", Key: "acct:42"}.
type Bucket struct {
	Scope string
	Key   string
}

// Rule is a Bucket plus its limit, counting window, and lock duration.
type Rule struct {
	Bucket
	Limit  int
	Window time.Duration
	Lock   time.Duration
}

func (b Bucket) hash() []byte {
	sum := sha256.Sum256([]byte(b.Scope + "\x00" + b.Key))
	return sum[:]
}

// Check returns how long the caller must wait if any bucket is locked,
// or zero when every bucket is open.
func Check(ctx context.Context, q Querier, buckets ...Bucket) (time.Duration, error) {
	var wait time.Duration
	for _, b := range buckets {
		if b.Key == "" {
			continue
		}
		var seconds sql.NullFloat64
		err := q.QueryRowContext(ctx,
			`SELECT extract(epoch FROM locked_until-now()) FROM auth_rate_limits
			 WHERE scope=$1 AND key_hash=$2 AND locked_until>now()`,
			b.Scope, b.hash()).Scan(&seconds)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return 0, err
		}
		if d := time.Duration(seconds.Float64 * float64(time.Second)); d > wait {
			wait = d
		}
	}
	return wait, nil
}

// Hit records one event against every rule and returns the remaining lock
// time when this event (or an earlier one) locked a bucket. Callers that
// count requests rather than failures should use a limit one above the
// number of requests they allow, and reject the request when Hit reports
// a lock.
func Hit(ctx context.Context, q Querier, rules ...Rule) (time.Duration, error) {
	var wait time.Duration
	for _, r := range rules {
		if r.Key == "" || r.Limit < 1 {
			continue
		}
		var seconds sql.NullFloat64
		err := q.QueryRowContext(ctx, `
			INSERT INTO auth_rate_limits(scope,key_hash,failures,window_started_at,locked_until,updated_at)
			VALUES($1,$2,1,now(),CASE WHEN $3<=1 THEN now()+make_interval(secs=>$5) END,now())
			ON CONFLICT(scope,key_hash) DO UPDATE SET
			 failures=CASE
			   WHEN auth_rate_limits.locked_until>now() THEN auth_rate_limits.failures
			   WHEN auth_rate_limits.window_started_at<=now()-make_interval(secs=>$4) THEN 1
			   ELSE auth_rate_limits.failures+1 END,
			 window_started_at=CASE
			   WHEN auth_rate_limits.locked_until>now() THEN auth_rate_limits.window_started_at
			   WHEN auth_rate_limits.window_started_at<=now()-make_interval(secs=>$4) THEN now()
			   ELSE auth_rate_limits.window_started_at END,
			 locked_until=CASE
			   WHEN auth_rate_limits.locked_until>now() THEN auth_rate_limits.locked_until
			   WHEN (CASE WHEN auth_rate_limits.window_started_at<=now()-make_interval(secs=>$4)
			              THEN 1 ELSE auth_rate_limits.failures+1 END)>=$3
			     THEN now()+make_interval(secs=>$5)
			   ELSE NULL END,
			 updated_at=now()
			RETURNING extract(epoch FROM locked_until-now())`,
			r.Scope, r.hash(), r.Limit, r.Window.Seconds(), r.Lock.Seconds()).Scan(&seconds)
		if err != nil {
			return 0, err
		}
		if seconds.Valid && seconds.Float64 > 0 {
			if d := time.Duration(seconds.Float64 * float64(time.Second)); d > wait {
				wait = d
			}
		}
	}
	// Opportunistic cleanup so rotating identifiers cannot grow the table
	// without bound. The updated_at index keeps this cheap when idle.
	if _, err := q.ExecContext(ctx,
		`DELETE FROM auth_rate_limits WHERE updated_at<now()-interval '7 days'`); err != nil {
		return 0, err
	}
	return wait, nil
}

// Reset clears buckets after a successful authentication.
func Reset(ctx context.Context, q Querier, buckets ...Bucket) error {
	for _, b := range buckets {
		if b.Key == "" {
			continue
		}
		if _, err := q.ExecContext(ctx,
			`DELETE FROM auth_rate_limits WHERE scope=$1 AND key_hash=$2`,
			b.Scope, b.hash()); err != nil {
			return err
		}
	}
	return nil
}
