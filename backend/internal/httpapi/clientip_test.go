package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
	for _, tc := range []struct {
		name, remote, forwarded, want string
	}{
		{"direct public peer ignores spoofed header", "203.0.113.9:443", "198.51.100.1", "203.0.113.9"},
		{"proxy chain uses observed client", "172.18.0.5:3000", "198.51.100.7, 172.18.0.2", "198.51.100.7"},
		{"spoofed entry before observed client ignored", "172.18.0.5:3000", "192.0.2.1, 198.51.100.7, 172.18.0.2", "198.51.100.7"},
		{"loopback without header", "127.0.0.1:3000", "", "127.0.0.1"},
		{"private chain without public address", "172.18.0.5:3000", "10.0.0.8", "10.0.0.8"},
		{"garbage header falls back to peer", "172.18.0.5:3000", "not-an-ip", "172.18.0.5"},
	} {
		r := httptest.NewRequest("POST", "/api/session", nil)
		r.RemoteAddr = tc.remote
		if tc.forwarded != "" {
			r.Header.Set("X-Forwarded-For", tc.forwarded)
		}
		if got := clientIP(r); got != tc.want {
			t.Errorf("%s: clientIP=%s want %s", tc.name, got, tc.want)
		}
	}
}
