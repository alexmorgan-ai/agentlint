// agentlint site worker: static assets + shareable receipts with real preview images.
//   /r/<payload>      -> page with og:image / twitter:card, then opens the interactive receipt
//   /r/<payload>.png  -> 1200x630 receipt card rendered at the edge (satori + resvg)
// <payload> = deflate-raw(JSON of scores only) in base64url. Nothing is stored anywhere.
import { ImageResponse, CustomFont, cache } from "@cf-wasm/og/workerd";
import { t } from "@cf-wasm/og/html-to-react";

const ORIGIN = "https://agentlint.alexmorgan.workers.dev";
const FONT = (w) => `https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/ttf/JetBrainsMono-${w}.ttf`;

const b64urlToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function decode(p) {
  const stream = new Blob([b64urlToBytes(p)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const j = JSON.parse(await new Response(stream).text());
  return {
    f: String(j.f || "CLAUDE.md").slice(0, 60),
    r: j.r ? String(j.r).slice(0, 80) : "",
    s: Math.max(0, Math.min(100, +j.s || 0)),
    t: Math.max(0, +j.t || 0),
    l: Math.max(0, +j.l || 0),
    p: +j.p > 0 ? +j.p : 3,
    q: +j.q > 0 ? +j.q : 300,
    i: (j.i || []).slice(0, 200).map(([r, l, tk]) => [String(r).slice(0, 30), +l || 0, +tk || 0]),
    x: (j.x || []).slice(0, 200).map(([n, tk]) => [String(n).slice(0, 40), +tk || 0]),
  };
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const money = (x) => "$" + (x >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(2));
const perTok = (d) => (d.p / 1e6) * d.q * 365;
const VERDICT = [[90, "a clean file. suspicious."], [75, "your agent mostly likes you."], [55, "your agent reads this every request. it is tired."], [35, "this is a novel. nobody asked for a novel."], [0, "your agent called. it wants a divorce."]];
const verdict = (s) => VERDICT.find(([m]) => s >= m)[1];
const NICE = { "too-long": "context window rent", vague: "vibes", duplicate: "said it twice", shouting: "CAPS LOCK tax", conflict: "always/never combo", secret: "leaked secret", "no-commands": "no test command", todo: "aged TODO", "external-link": "link it won't open", "caps-lines": "yelling", "no-structure": "wall of text", "commands-not-code": "plain-text bash", "too-short": "almost nothing" };
const who = (d) => (d.r ? d.r.split("/").pop() + "'s " : "my ") + d.f;

function card(d) {
  const k = perTok(d), total = d.t * k;
  const rows = (d.x.length > 1 ? [...d.x].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([n, tk]) => [n.toLowerCase(), tk * k]) : [])
    .concat(d.i.slice(0, d.x.length > 1 ? 3 : 9).map(([r, l, tk]) => [(NICE[r] || r) + (l ? " L" + l : ""), tk * k]));
  const color = d.s >= 75 ? "#1f9d6b" : d.s >= 45 ? "#ff7a29" : "#e5484d";
  const line = (a, b, bold) => `<div style="display:flex;flex-shrink:0;justify-content:space-between;width:100%;font-size:19px;${bold ? "font-weight:800;" : ""}color:#1b1b1b;margin-top:5px"><span style="display:flex">${esc(a.length > 26 ? a.slice(0, 25) + "…" : a)}</span><span style="display:flex">${esc(b)}</span></div>`;
  return `<div style="display:flex;width:1200px;height:630px;background:#f7f5f0;font-family:'JetBrains Mono';padding:56px 64px;justify-content:space-between">
  <div style="display:flex;flex-direction:column;justify-content:space-between;width:600px">
    <div style="display:flex;font-size:18px;letter-spacing:3px;color:#8a8d95">CONTEXT WINDOW MART · AGENTLINT</div>
    <div style="display:flex;flex-direction:column">
      <div style="display:flex;font-size:28px;color:#4a4d55">${esc(who(d))} costs</div>
      <div style="display:flex;font-size:110px;font-weight:800;color:#16171a;letter-spacing:-4px;line-height:1.05">${money(total)}</div>
      <div style="display:flex;font-size:26px;color:#4a4d55">per year · ${d.t.toLocaleString("en-US")} tokens × ${d.q} req/day</div>
    </div>
    <div style="display:flex;align-items:center">
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:150px;height:150px;border-radius:75px;border:6px solid ${color};color:${color};transform:rotate(-10deg)">
        <div style="display:flex;font-size:46px;font-weight:800">${d.s}</div><div style="display:flex;font-size:16px;font-weight:800">/100</div>
      </div>
      <div style="display:flex;flex-direction:column;margin-left:28px;width:400px">
        <div style="display:flex;font-size:24px;color:#16171a">"${esc(verdict(d.s))}"</div>
        <div style="display:flex;font-size:18px;color:#8a8d95;margin-top:10px">get yours → agentlint.alexmorgan.workers.dev</div>
      </div>
    </div>
  </div>
  <div style="display:flex;flex-direction:column;width:420px;background:#ffffff;padding:30px 30px;box-shadow:0 20px 40px rgba(0,0,0,.15);transform:rotate(1.5deg)">
    <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:8px;flex-shrink:0">
      <div style="display:flex;font-size:24px;font-weight:800;color:#1b1b1b;line-height:1.2">CONTEXT WINDOW MART</div>
      <div style="display:flex;font-size:14px;color:#777;line-height:1.4;margin-top:4px">open 24/7 · no refunds</div>
    </div>
    <div style="display:flex;flex-shrink:0;border-top:2px dashed #bbb;margin:6px 0"></div>
    ${line(d.f + ", " + d.l + " lines", money(total), true)}
    <div style="display:flex;flex-shrink:0;border-top:2px dashed #bbb;margin:10px 0 4px"></div>
    ${rows.map(([a, b]) => line(a, b ? money(b) : "priceless")).join("")}
    <div style="display:flex;flex-shrink:0;border-top:2px dashed #bbb;margin:12px 0 4px"></div>
    ${line("TOTAL / YEAR", money(total), true)}
    <div style="display:flex;margin-top:auto;height:30px;flex-shrink:0;width:100%;background:repeating-linear-gradient(90deg,#111 0px,#111 3px,#fff 3px,#fff 5px,#111 5px,#111 6px,#fff 6px,#fff 9px)"></div>
  </div>
</div>`;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (/^\/receipt\/?$/.test(url.pathname)) return Response.redirect(ORIGIN + "/" + url.search, 301); // old links; browsers keep the #fragment
    const m = url.pathname.match(/^\/r\/([A-Za-z0-9_-]{8,6000})(\.png)?$/);
    if (!m) return env.ASSETS.fetch(req);
    let d;
    try { d = await decode(m[1]); } catch { return Response.redirect(ORIGIN + "/", 302); }

    if (m[2]) {
      const hit = await caches.default.match(req);
      if (hit) return hit;
      cache.setExecutionContext(ctx);
      const res = await ImageResponse.async(t(card(d)), {
        width: 1200, height: 630,
        fonts: [new CustomFont("JetBrains Mono", () => fetch(FONT("Regular")).then((r) => r.arrayBuffer()), { weight: 400 }),
                new CustomFont("JetBrains Mono", () => fetch(FONT("ExtraBold")).then((r) => r.arrayBuffer()), { weight: 800 })],
      });
      const out = new Response(res.body, { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" } });
      ctx.waitUntil(caches.default.put(req, out.clone()));
      return out;
    }

    const total = money(d.t * perTok(d));
    const title = `${who(d)} costs ${total}/year`;
    const desc = `agentlint score ${d.s}/100. "${verdict(d.s)}" Get an itemized receipt for your CLAUDE.md / AGENTS.md.`;
    const img = `${ORIGIN}/r/${m[1]}.png`;
    const go = `${ORIGIN}/#z=${m[1]}`;
    return new Response(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${ORIGIN}/r/${m[1]}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@alexmorgantlv">
<meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0;url=${go}"></head><body><script>location.replace(${JSON.stringify(go)})</script><a href="${go}">open the receipt</a></body></html>`,
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" } });
  },
};
