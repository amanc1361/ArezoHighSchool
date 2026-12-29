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
// The bundled deployment convention is live.<site-domain> (see deploy.sh),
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
  if (local && !pageLocal) {
    return "wss://live." + pageHostname.replace(/^www\./, "");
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
