package httpapi

import (
	"net"
	"net/http"
	"strings"
)

// clientIP returns the address used for authentication rate limiting.
//
// In production the API is only reachable through Caddy -> web (Next.js
// rewrite) -> api, so RemoteAddr is the web container and the real client
// is in X-Forwarded-For. That header is only trusted when the immediate
// peer is loopback/private (our own proxy chain); a directly exposed API
// ignores it, so clients cannot spoof their way around the IP limit.
//
// Within the chain the last public address wins: proxies append the peer
// they saw, so a client-supplied spoofed entry sits before the address
// Caddy actually observed and is ignored.
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = strings.TrimSpace(r.RemoteAddr)
	}
	peer := net.ParseIP(host)
	if peer == nil {
		return host
	}
	if !peer.IsLoopback() && !peer.IsPrivate() {
		return peer.String()
	}
	var first string
	var lastPublic string
	for _, part := range strings.Split(r.Header.Get("X-Forwarded-For"), ",") {
		ip := net.ParseIP(strings.TrimSpace(part))
		if ip == nil {
			continue
		}
		if first == "" {
			first = ip.String()
		}
		if !ip.IsLoopback() && !ip.IsPrivate() {
			lastPublic = ip.String()
		}
	}
	if lastPublic != "" {
		return lastPublic
	}
	if first != "" {
		return first
	}
	return peer.String()
}
