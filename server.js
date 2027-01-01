// CheatsHub → NOWPayments relay (Render / Node web service).
// NOWPayments 404s requests from Cloudflare Workers; this runs off Cloudflare and forwards
// them. The Worker calls  https://<this>/np/<path>  → https://api.nowpayments.io/v1/<path>.
//
// Set these in Render → your service → Environment:
//   NOWPAYMENTS_API_KEY = your real NOWPayments API key (the one that works on Komerza)
//   RELAY_SECRET        = a long random string (must match NP_RELAY_SECRET on the Worker)
// Render sets PORT automatically — do not set it yourself.

const http = require("http");

const API_KEY = process.env.NOWPAYMENTS_API_KEY || "";
const SECRET = process.env.RELAY_SECRET || "";
const UPSTREAM = "https://api.nowpayments.io/v1/";
const PORT = process.env.PORT || 3000;

const server = http.createServer(async (req, res) => {
  const send = (status, text, ct) => {
    res.writeHead(status, { "Content-Type": ct || "text/plain" });
    res.end(text);
  };
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch { return send(400, "bad url"); }

  // Health check.
  if (url.pathname === "/" || url.pathname === "") return send(200, "ok");

  // Egress self-test (no key, no secret): open  <relay>/check  in a browser.
  // You want:  upstream 200 {"message":"OK"}  — proves this host reaches NOWPayments.
  if (url.pathname === "/check") {
    try {
      const r = await fetch(UPSTREAM + "status");
      return send(200, "upstream " + r.status + " " + (await r.text()).slice(0, 120));
    } catch {
      return send(502, "upstream fetch FAILED — this host is also blocked");
    }
  }

  if (!url.pathname.startsWith("/np/")) return send(404, "Not found");
  if (!API_KEY || !SECRET) return send(500, "Relay not configured");
  if (req.headers["x-relay-secret"] !== SECRET) return send(403, "Forbidden");

  // Read the request body (for POST).
  let body = "";
  try { for await (const chunk of req) body += chunk; } catch { return send(400, "bad body"); }

  const method = (req.method || "GET").toUpperCase();
  const target = UPSTREAM + url.pathname.slice("/np/".length) + (url.search || "");

  try {
    const r = await fetch(target, {
      method,
      headers: {
        "x-api-key": API_KEY,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: method === "GET" || method === "HEAD" ? undefined : body,
    });
    const text = await r.text();
    send(r.status, text, r.headers.get("content-type") || "application/json");
  } catch {
    send(502, JSON.stringify({ error: "relay upstream failed" }), "application/json");
  }
});

server.listen(PORT, () => console.log("NOWPayments relay listening on " + PORT));
