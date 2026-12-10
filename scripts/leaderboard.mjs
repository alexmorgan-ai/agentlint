// most expensive agent instruction files in popular repos -> leaderboard.json
import { lint } from "../src/lint.js";
import { writeFileSync } from "node:fs";
const T = process.env.GH;
const REPOS = `vercel/next.js openai/codex anthropics/claude-code microsoft/vscode facebook/react langchain-ai/langchain astral-sh/uv supabase/supabase cloudflare/workers-sdk denoland/deno oven-sh/bun vitejs/vite pydantic/pydantic huggingface/transformers apache/airflow getsentry/sentry n8n-io/n8n PostHog/posthog grafana/grafana mastra-ai/mastra vercel/ai microsoft/TypeScript nodejs/node home-assistant/core zed-industries/zed sst/opencode google-gemini/gemini-cli block/goose continuedev/continue cline/cline All-Hands-AI/OpenHands microsoft/playwright prisma/prisma tailwindlabs/tailwindcss shadcn-ui/ui calcom/cal.com twentyhq/twenty excalidraw/excalidraw ollama/ollama vllm-project/vllm pytorch/pytorch elastic/kibana medusajs/medusa directus/directus appwrite/appwrite payloadcms/payload biomejs/biome withastro/astro sveltejs/svelte nuxt/nuxt remix-run/react-router TanStack/router trpc/trpc drizzle-team/drizzle-orm hashicorp/terraform kubernetes/kubernetes dagger/dagger temporalio/temporal mlflow/mlflow run-llama/llama_index crewAIInc/crewAI microsoft/autogen browser-use/browser-use OpenHands/OpenHands Aider-AI/aider anthropics/anthropic-sdk-python openai/openai-agents-python modelcontextprotocol/servers`.split(/\s+/);
const FILES = ["CLAUDE.md", "AGENTS.md", "GEMINI.md", ".cursorrules", ".github/copilot-instructions.md"];
const gh = (p, raw) => fetch("https://api.github.com" + p, { headers: { authorization: `Bearer ${T}`, accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "user-agent": "alex" } });
const out = [];
for (const repo of REPOS) {
  const info = await gh(`/repos/${repo}`); if (!info.ok) continue;
  const { default_branch, stargazers_count, full_name } = await info.json();
  for (const f of FILES) {
    const r = await gh(`/repos/${full_name}/contents/${f}?ref=${default_branch}`, true);
    if (!r.ok) continue;
    const text = await r.text();
    if (text.length < 40) continue;
    const x = lint(text);
    out.push({ repo: full_name, stars: stargazers_count, file: f, tokens: x.tokens, lines: x.lines, score: x.score, issues: x.issues.length, usd_year: +(x.tokens * 3 / 1e6 * 300 * 365).toFixed(2) });
  }
}
out.sort((a, b) => b.tokens - a.tokens);
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
for (const o of out.slice(0, 25)) console.log(o.repo.padEnd(34), o.file.padEnd(32), String(o.tokens).padStart(6), "tok", String(o.score).padStart(3), "/100  $" + o.usd_year);
console.log("files:", out.length);
