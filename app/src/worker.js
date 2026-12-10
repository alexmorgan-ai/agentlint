// agentlint GitHub App: stateless check of CLAUDE.md / AGENTS.md / .cursorrules on every PR.
// No database, no stored code. Webhook in -> fetch the files at that commit -> lint -> check run out.
import { lint, approxTokens } from "../../src/lint.js";
import LANDING from "./landing.html";

const FILES = ["CLAUDE.md", "AGENTS.md", ".cursorrules", "GEMINI.md", ".github/copilot-instructions.md", ".windsurfrules", "CONVENTIONS.md"];
const CHECK_NAME = "agentlint";
const MIN_SCORE = 70;
const enc = new TextEncoder();

// ---------- crypto helpers ----------
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const b64urlStr = (s) => b64url(enc.encode(s));

async function verify(secret, body, sigHeader) {
  if (!sigHeader?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const got = sigHeader.slice(7);
  if (got.length !== hex.length) return false;
  let d = 0;
  for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}

async function appJwt(env) {
  const pem = env.PRIVATE_KEY.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const data = b64urlStr(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64urlStr(JSON.stringify({ iat: now - 60, exp: now + 540, iss: env.APP_ID }));
  return data + "." + b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(data)));
}

// ---------- GitHub API ----------
async function gh(path, token, init = {}) {
  const r = await fetch("https://api.github.com" + path, {
    ...init,
    headers: { authorization: `Bearer ${token}`, accept: init.accept || "application/vnd.github+json", "user-agent": "agentlint-app", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return r;
}

async function installToken(env, installationId) {
  const r = await gh(`/app/installations/${installationId}/access_tokens`, await appJwt(env), { method: "POST" });
  if (!r.ok) throw new Error("installation token " + r.status);
  return (await r.json()).token;
}

// markdown sections -> receipt line items (titles + token counts only)
function secs(lines) {
  const out = []; let cur = ["(intro)", ""], fence = false;
  for (const ln of lines) {
    if (/^\s*(```|~~~)/.test(ln)) fence = !fence;
    const h = !fence && ln.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
    if (h) { if (cur[1].trim() || cur[0] !== "(intro)") out.push([cur[0], approxTokens(cur[1])]); cur = [h[2].replace(/[`*_]/g, "").slice(0, 40), ln + "\n"]; }
    else cur[1] += ln + "\n";
  }
  out.push([cur[0], approxTokens(cur[1])]);
  return out.filter(([, t]) => t > 0).slice(0, 60);
}

// ---------- the actual check ----------
const LEVEL = { error: "failure", warn: "warning", info: "notice" };

export async function runCheck(env, installationId, repo, sha) {
  const token = await installToken(env, installationId);
  const found = [];
  for (const f of FILES) {
    const r = await gh(`/repos/${repo}/contents/${encodeURI(f)}?ref=${sha}`, token, { accept: "application/vnd.github.raw+json" });
    if (r.ok) found.push([f, await r.text()]);
  }
  const results = found.map(([file, text]) => {
    const r = lint(text), lines = text.split(/\r?\n/), seen = new Set();
    const i = [];
    for (const it of r.issues) {
      const k = it.rule + ":" + it.line; if (seen.has(k)) continue; seen.add(k);
      i.push([it.rule, it.line || 0, it.line ? approxTokens(lines[it.line - 1] || "") : it.rule === "too-long" ? Math.max(0, r.tokens - 1500) : 0]);
    }
    // receipt lives in the URL fragment: browsers never send it to a server, and no file content is in it
    const payload = { f: file, r: repo, c: sha, d: new Date().toISOString().slice(0, 10), s: r.score, t: r.tokens, l: r.lines, i, x: secs(lines) };
    return { file, payload, ...r };
  });
  // share link with a rendered preview image (/r/<deflate-raw b64url>): pastes nicely in Slack/X/LinkedIn
  for (const r of results) {
    const z = new Uint8Array(await new Response(new Blob([JSON.stringify(r.payload)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    r.receipt = "https://agentlint.alexmorgan.workers.dev/r/" + b64url(z);
  }
  const worst = results.length ? Math.min(...results.map((r) => r.score)) : null;
  const hasError = results.some((r) => r.issues.some((i) => i.sev === "error"));
  const conclusion = !results.length ? "neutral" : worst >= MIN_SCORE && !hasError ? "success" : "failure";

  const title = !results.length
    ? "no agent instruction files found"
    : results.map((r) => `${r.file} ${r.score}/100`).join(" · ");
  let summary = !results.length
    ? `Looked for ${FILES.map((f) => "`" + f + "`").join(", ")} at \`${sha.slice(0, 7)}\` and found none. Nothing to lint. (Agents work better with a short AGENTS.md: how to build, how to test, what not to touch.)`
    : `| file | score | ~tokens | issues | cost |\n|---|---|---|---|---|\n` +
      results.map((r) => `| \`${r.file}\` | **${r.score}**/100 | ${r.tokens.toLocaleString("en-US")} | ${r.issues.length} | [🧾 receipt](${r.receipt}) |`).join("\n") +
      `\n\nPasses at **${MIN_SCORE}+** with no errors. Every token in these files is paid on every agent request.\n\n` +
      results.map((r) => `### ${r.file}\n` + (r.issues.length ? r.issues.map((i) => `- **${i.sev}** ${i.line ? `L${i.line} ` : ""}\`${i.rule}\`: ${i.msg}`).join("\n") : "- clean. suspicious, but clean.")).join("\n\n");
  summary = (results.length ? results.map((r) => `### [🧾 What ${r.file} costs you per year →](${r.receipt})`).join("\n") + "\n\n" : "") + summary;
  summary += `\n\n---\nStateless: nothing is stored. Receipts are built from scores only, no file content. · [agentlint](https://github.com/alexmorgan-ai/agentlint)`;

  const annotations = results.flatMap((r) => r.issues.map((i) => ({
    path: r.file, start_line: i.line || 1, end_line: i.line || 1, annotation_level: LEVEL[i.sev] || "notice", title: i.rule, message: i.msg,
  }))).slice(0, 50);

  const r = await gh(`/repos/${repo}/check-runs`, token, {
    method: "POST",
    body: JSON.stringify({ name: CHECK_NAME, head_sha: sha, status: "completed", conclusion, completed_at: new Date().toISOString(), output: { title, summary: summary.slice(0, 65000), annotations } }),
  });
  if (!r.ok) throw new Error("check-run " + r.status + " " + (await r.text()).slice(0, 200));
  return { repo, sha, conclusion, title };
}

async function defaultHead(env, installationId, repo) {
  const token = await installToken(env, installationId);
  const r = await gh(`/repos/${repo}`, token);
  if (!r.ok) return null;
  const { default_branch } = await r.json();
  const b = await gh(`/repos/${repo}/commits/${encodeURIComponent(default_branch)}`, token);
  return b.ok ? (await b.json()).sha : null;
}

async function handle(env, event, p) {
  const inst = p.installation?.id;
  if (!inst) return;
  if (event === "pull_request" && ["opened", "synchronize", "reopened", "ready_for_review"].includes(p.action))
    return runCheck(env, inst, p.repository.full_name, p.pull_request.head.sha);
  if (event === "push" && p.after && !/^0+$/.test(p.after) && p.ref === `refs/heads/${p.repository.default_branch}`)
    return runCheck(env, inst, p.repository.full_name, p.after);
  if (event === "check_suite" && p.action === "rerequested") return runCheck(env, inst, p.repository.full_name, p.check_suite.head_sha);
  if (event === "check_run" && p.action === "rerequested") return runCheck(env, inst, p.repository.full_name, p.check_run.head_sha);
  if ((event === "installation" && p.action === "created") || (event === "installation_repositories" && p.action === "added")) {
    const repos = (p.repositories || p.repositories_added || []).slice(0, 10);
    for (const { full_name } of repos) {
      const sha = await defaultHead(env, inst, full_name);
      if (sha) await runCheck(env, inst, full_name, sha).catch((e) => console.log("install-run", full_name, e.message));
    }
  }
}

const page = (title, body) => new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title><script defer src="https://analytics.pomegra.io/script.js" data-website-id="847b6cb7-003d-412e-ad70-33bc4c905338" data-exclude-hash="true" data-exclude-search="true"></script>${title==="connected"?'<script>addEventListener("load",()=>setTimeout(()=>window.umami&&umami.track("app_installed"),800))</script>':""}<link rel=stylesheet href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700;800&display=swap"><body style="font:17px/1.6 Inter,sans-serif;background:#f7f5f0;color:#16171a;max-width:640px;margin:12vh auto;padding:0 24px">${body}</body>`, { headers: { "content-type": "text/html; charset=utf-8" } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/webhook") {
      const body = await req.text();
      if (!(await verify(env.WEBHOOK_SECRET, body, req.headers.get("x-hub-signature-256")))) return new Response("bad signature", { status: 401 });
      const event = req.headers.get("x-github-event");
      ctx.waitUntil(handle(env, event, JSON.parse(body)).catch((e) => console.log("webhook", event, e.message)));
      return new Response("ok", { status: 202 });
    }
    // "Connect GitHub" on the receipt page: GitHub App user auth. The token goes back in the URL
    // fragment and lives only in the visitor's browser tab (sessionStorage). Nothing kept here.
    if (url.pathname === "/login") {
      const state = crypto.randomUUID();
      const to = new URL("https://github.com/login/oauth/authorize");
      to.searchParams.set("client_id", env.CLIENT_ID);
      to.searchParams.set("redirect_uri", "https://agentlint-app.alexmorgan.workers.dev/oauth");
      to.searchParams.set("state", state);
      return new Response(null, { status: 302, headers: { location: to.toString(), "set-cookie": `st=${state}; Path=/oauth; Max-Age=600; HttpOnly; Secure; SameSite=Lax` } });
    }
    if (url.pathname === "/oauth") {
      const code = url.searchParams.get("code"), state = url.searchParams.get("state");
      const cookie = (req.headers.get("cookie") || "").match(/(?:^|;\s*)st=([^;]+)/)?.[1];
      if (!code) return new Response("missing code", { status: 400 });
      if (state && state !== cookie) return new Response("state mismatch, try again", { status: 400 });
      const r = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST", headers: { accept: "application/json", "content-type": "application/json", "user-agent": "agentlint-app" },
        body: JSON.stringify({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, code }),
      });
      const j = await r.json();
      if (!j.access_token) return new Response("GitHub said no: " + (j.error_description || j.error || r.status), { status: 400 });
      return new Response(null, { status: 302, headers: { location: "https://agentlint.alexmorgan.workers.dev/receipt#gh=" + j.access_token, "set-cookie": "st=; Path=/oauth; Max-Age=0" } });
    }
    if (url.pathname === "/callback") return page("almost", `<h1 style="font-weight:800;letter-spacing:-.03em">app created</h1><p>finishing setup…</p>`);
    if (url.pathname === "/setup") return page("connected", `<p style="font:600 12px monospace;letter-spacing:.14em;color:#1f9d6b">● CONNECTED</p><h1 style="font-weight:800;font-size:44px;letter-spacing:-.04em;line-height:1.05">done. your agent files are under inspection.</h1><p style="color:#4a4d55">Open the latest commit or any pull request: an <b>agentlint</b> check shows up with a score and line-by-line notes. Nothing is stored, ever.</p><p><a href="/" style="color:#2357ff">← back</a></p>`);
    if (url.pathname === "/health") return Response.json({ ok: true, app: !!env.APP_ID });
    if (url.pathname === "/") return new Response(LANDING.replaceAll("{{INSTALL}}", `https://github.com/apps/${env.APP_SLUG || "agentlint-check"}/installations/new`), { headers: { "content-type": "text/html; charset=utf-8" } });
    return new Response("not found", { status: 404 });
  },
};
