// Normalize the LiveKit address returned by the API before connecting.
//
// Two server misconfigurations used to make the class unjoinable from a
// phone even though settings looked right in the panel:
//  - ws://localhost:7880 (the old compose.yaml/.env.example default) was
//    handed to the browser. On a phone localhost is the phone itself, and
//    an https page also blocks the plain ws:// connection as mixed content.
//  - ws://live.<domain> on an https page is likewise blocked; the bundled
//    deployment terminates TLS at Caddy on live.<domain>, so wss:// is the
//    address that actually works.
// The bundled deployment convention is <site-domain>/livekit (see deploy.sh),
// so a localhost placeholder on a public page is rewritten to that host.
export function normalizeConnectUrl(raw: string, pageProtocol: string, pageHostname: string): string {
  const url = (raw || "").trim();
  if (!url) return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  const pageLocal = ["localhost", "127.0.0.1", "::1"].includes(pageHostname);
  const barePageHost = pageHostname.replace(/^www\./, "");
  // Same-origin proxy: the bundled deployment serves LiveKit under
  // /livekit on the site domain itself (see deploy.sh Caddyfile), so no
  // live.<domain> DNS record, certificate or CDN bypass is needed. The
  // old live.<domain> address failed with "Failed to fetch" whenever that
  // subdomain sat behind the CDN or had no valid certificate, even though
  // the site itself loaded fine.
  if (!pageLocal && (local || parsed.hostname === "live." + barePageHost)) {
    return "wss://" + pageHostname + "/livekit";
  }
  if (pageProtocol === "https:" && parsed.protocol === "ws:" && !local) {
    parsed.protocol = "wss:";
    // A plain-ws port (7880) is the internal LiveKit port; the public
    // TLS endpoint is 443 via the reverse proxy.
    if (parsed.port === "7880") parsed.port = "";
    return parsed.toString().replace(/\/$/, "");
  }
  return url;
}
