#!/usr/bin/env node
import { readFileSync, existsSync } from "node:fs";
import { lint } from "../src/lint.js";

const DEFAULTS = ["CLAUDE.md", "AGENTS.md", ".cursorrules", "GEMINI.md", ".github/copilot-instructions.md", ".windsurfrules"];
const args = process.argv.slice(2);
const json = args.includes("--json");
let files = args.filter((a) => !a.startsWith("--"));
if (!files.length) files = DEFAULTS.filter(existsSync);
if (!files.length) {
  console.error("no agent instruction file found. usage: agentlint [CLAUDE.md ...] [--json]");
  process.exit(2);
}

const c = (code, s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const icon = { error: c(31, "✖"), warn: c(33, "▲"), info: c(36, "·") };
let worst = 100;
const out = [];
for (const f of files) {
  const r = lint(readFileSync(f, "utf8"));
  worst = Math.min(worst, r.score);
  if (json) { out.push({ file: f, ...r }); continue; }
  console.log(`\n${c(1, f)}  score ${c(r.score >= 80 ? 32 : r.score >= 50 ? 33 : 31, r.score)}/100  ~${r.tokens} tokens, ${r.lines} lines`);
  if (!r.issues.length) console.log("  looks good 👌");
  for (const i of r.issues) console.log(`  ${icon[i.sev]} ${i.line ? c(2, `L${i.line} `) : ""}${i.msg} ${c(2, `[${i.rule}]`)}`);
}
if (json) console.log(JSON.stringify(out, null, 2));
process.exit(worst < 50 ? 1 : 0);
