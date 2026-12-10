// agentlint: lint the instruction files you give coding agents
// (CLAUDE.md, AGENTS.md, .cursorrules, copilot-instructions.md, GEMINI.md ...)
// zero dependencies, runs in node and in the browser.

const VAGUE = [
  /\bbe careful\b/i, /\bmake sure (?:to )?(?:write|use) (?:good|clean|quality)\b/i,
  /\bclean code\b/i, /\bbest practices?\b/i, /\bhigh[- ]quality\b/i,
  /\bwrite (?:good|nice|proper) code\b/i, /\bfollow (?:the )?conventions\b/i,
  /\bas needed\b/i, /\bwhen appropriate\b/i, /\bif (?:it )?makes sense\b/i,
  /\bthink step by step\b/i, /\byou are an? (?:expert|senior|world[- ]class)\b/i,
];

const SECRET = [
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, "an API key (sk-...)"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "a GitHub token"],
  [/\bAKIA[0-9A-Z]{16}\b/, "an AWS access key"],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, "a Slack token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(?:password|passwd|secret|api[_-]?key)\s*[:=]\s*['"]?[^\s'"]{8,}/i, "a hardcoded credential"],
];

const CMD_HINT = /\b(npm|pnpm|yarn|bun|npx|make|cargo|go (?:test|build|run)|pytest|uv|poetry|pip|docker|gradle|mvn|dotnet|just|tox)\b/;

export const approxTokens = (s) => Math.ceil(s.length / 4);

function norm(l) {
  return l.toLowerCase().replace(/[`*_>#\-\d.)(:\[\]]/g, " ").replace(/\s+/g, " ").trim();
}

export function lint(text, opts = {}) {
  const lines = text.split(/\r?\n/);
  const issues = [];
  const add = (sev, rule, msg, line, penalty) => issues.push({ sev, rule, msg, line, penalty });
  const tokens = approxTokens(text);
  const nonEmpty = lines.filter((l) => l.trim()).length;

  // 1. size: every line is paid for on every single request
  if (tokens > 4000) add("error", "too-long", `~${tokens} tokens. this file goes into every request: aim for under ~1500. move rare stuff to docs the agent can open when needed.`, undefined, Math.min(45, Math.round((tokens - 1500) / 100)));
  else if (tokens > 1800) add("warn", "too-long", `~${tokens} tokens. still fine, but every line here is paid on every request. under ~1500 is a good target.`);
  if (nonEmpty < 5) add("warn", "too-short", "barely anything here. at minimum: how to build, how to test, and what not to touch.");

  // 2. commands: the single most useful thing in these files
  const hasFence = /```/.test(text);
  if (!CMD_HINT.test(text)) add("warn", "no-commands", "no build/test commands found. the agent will guess them (and guess wrong). add the exact commands.");
  else if (!hasFence && !/`[^`]+`/.test(text)) add("info", "commands-not-code", "commands aren't in `code` formatting, so they're easy to misread. wrap them in backticks.");

  let shout = 0, caps = 0;
  const seen = new Map();
  const always = [], never = [];
  let inFence = false;
  lines.forEach((raw, i) => {
    const n = i + 1, l = raw.trim();
    if (/^(```|~~~)/.test(l)) { inFence = !inFence; return; }
    if (!l) return;
    for (const [re, what] of SECRET) if (re.test(l)) add("error", "secret", `looks like ${what}. never put secrets in agent files: they end up in logs and prompts.`, n);
    if (inFence || /^#{1,6}\s/.test(l)) return; // code examples and headings aren't instructions
    for (const re of VAGUE) {
      const m = l.match(re);
      if (m) { add("warn", "vague", `"${m[0]}" doesn't change behaviour. say the concrete rule instead (e.g. which linter, which pattern).`, n); break; }
    }
    const k = (l.match(/\b(IMPORTANT|CRITICAL|MUST|NEVER|ALWAYS)\b/g) || []).length;
    shout += k;
    const letters = l.replace(/[^A-Za-z]/g, "");
    if (letters.length > 25 && letters === letters.toUpperCase()) caps++;
    const key = norm(l);
    if (key.length > 25) {
      if (seen.has(key)) add("warn", "duplicate", `same instruction as line ${seen.get(key)}. say it once.`, n);
      else seen.set(key, n);
    }
    const a = l.match(/\balways\s+(?:use\s+)?([a-z][\w.-]*\w)/i); if (a) always.push([a[1].toLowerCase(), n]);
    const v = l.match(/\b(?:never|don'?t|do not)\s+(?:use\s+)?([a-z][\w.-]*\w)/i); if (v) never.push([v[1].toLowerCase(), n]);
    if (/https?:\/\/\S+/.test(l) && /\b(read|see|check|follow)\b/i.test(l) && !/github\.com|docs?\./i.test(l)) add("info", "external-link", "the agent may not fetch links. if this matters, inline the 2-3 key points.", n);
    if (/\b(TODO|TBD|FIXME)\b/.test(l)) add("info", "todo", "unfinished note in the instructions. the agent will read it literally.", n);
  });

  for (const [w, n1] of always) for (const [w2, n2] of never) if (w === w2 && w.length > 2)
    add("error", "conflict", `"always ${w}" (line ${n1}) vs "never/don't ${w}" (line ${n2}). pick one.`, n2);

  const shoutRate = shout / Math.max(nonEmpty, 1);
  if (shout >= 8 && shoutRate > 0.15) add("warn", "shouting", `${shout} IMPORTANT/MUST/NEVER/ALWAYS. when everything is critical nothing is. keep caps for the 2-3 rules that really matter.`);
  if (caps >= 3) add("info", "caps-lines", `${caps} lines in ALL CAPS. modern models follow normal sentences fine.`);

  const headings = lines.filter((l) => /^#{1,3}\s/.test(l)).length;
  if (nonEmpty > 40 && headings < 2) add("info", "no-structure", "long file with no headings. split into sections (Commands / Code style / Don't touch) so it's skimmable for you and the agent.");

  const weight = { error: 15, warn: 6, info: 2 };
  const score = Math.max(0, 100 - issues.reduce((s, x) => s + (x.penalty ?? weight[x.sev]), 0));
  issues.sort((a, b) => ["error", "warn", "info"].indexOf(a.sev) - ["error", "warn", "info"].indexOf(b.sev) || (a.line || 0) - (b.line || 0));
  return { score, tokens, lines: lines.length, issues };
}
