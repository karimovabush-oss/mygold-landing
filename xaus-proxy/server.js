const http = require("node:http");
const PORT = Number(process.env.PORT || 10000);
const ORIGIN = "https://xaus.com";
const cache = new Map();
const TTL = { spot: 30000, intraday: 300000 };
const stale = new Map();
function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "https://mygoldgroup.uz",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}
async function getData(kind) {
  const now = Date.now(), hit = cache.get(kind);
  if (hit && now - hit.at < TTL[kind]) return { ...hit.data, proxy_cache: true };
  const path = kind === "spot"
    ? "/api/v1/spot?currency=USD&unit=gram&compact=1"
    : "/api/v1/intraday?symbol=xau&hours=48";
  try {
    const response = await fetch(ORIGIN + path, { headers: { Accept: "application/json", "User-Agent": "MYGOLD-XAUS-Proxy/1.0" }, signal: AbortSignal.timeout(12000) });
    const data = await response.json();
    if (!response.ok) throw new Error("XAUS HTTP " + response.status + (data.error ? ": " + data.error : ""));
    if (kind === "spot" && !(Number(data.per_gram_usd) > 0 || Number(data.xau?.price) > 0)) throw new Error("XAUS returned no spot price");
    if (kind === "intraday" && !Array.isArray(data.points)) throw new Error("XAUS returned invalid intraday data");
    cache.set(kind, { at: now, data });
    stale.set(kind, data);
    return { ...data, proxy_cache: false };
  } catch (err) {
    const last = stale.get(kind);
    if (last) return { ...last, proxy_stale: true, proxy_error: String(err.message || err) };
    throw err;
  }
}
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin": "https://mygoldgroup.uz", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" }); return res.end(); }
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  if (req.url === "/healthz") return send(res, 200, { ok: true, service: "mygold-xaus-proxy" });
  const kind = req.url.split("?")[0] === "/spot" ? "spot" : req.url.split("?")[0] === "/intraday" ? "intraday" : null;
  if (!kind) return send(res, 404, { error: "Not found" });
  try { send(res, 200, await getData(kind)); }
  catch (err) { send(res, 502, { error: "XAUS upstream unavailable", detail: String(err.message || err) }); }
}).listen(PORT, "0.0.0.0", () => console.log("MYGOLD XAUS proxy listening on " + PORT));
