# agentlint

lint the instruction files you give coding agents: `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `GEMINI.md`, `.github/copilot-instructions.md`.

**try it in the browser:** https://agentlint.alexmorgan.workers.dev (runs locally, nothing gets uploaded)

```
npx agentfile-lint            # finds the usual files in the current repo
npx agentfile-lint CLAUDE.md  # or point it at files
npx agentfile-lint --json     # for CI
```

exits 1 when a file scores under 50, so you can drop it in CI.

**new:** [receipt mode](https://agentlint.alexmorgan.workers.dev/receipt) prints an itemized bill of what your CLAUDE.md costs per year. slightly judgmental.

**GitHub App:** [connect a repo in two clicks](https://agentlint-app.alexmorgan.workers.dev), every PR gets an `agentlint` check with notes on the exact lines. Stateless, source in [`app/`](app/). [Demo PR](https://github.com/alexmorgan-ai/agentlint-demo/pull/1).

## why

these files get sent with every single request. so every vague line costs tokens forever and changes nothing. after cleaning up a bunch of them at work I kept seeing the same problems:

- **too long.** a 900-line CLAUDE.md is ~6k tokens on every call. the agent doesn't need your whole wiki, it needs the commands and the 10 rules that matter.
- **no commands.** the most useful thing you can tell an agent is how to build and test. half the files I've seen don't say.
- **vague stuff.** "write clean code", "follow best practices", "you are a world-class engineer". none of it changes behaviour.
- **contradictions.** "always use X" on line 12, "don't use X" on line 80.
- **SHOUTING.** when 30 lines say IMPORTANT, none of them are.
- **secrets.** yes, people paste API keys in there.

## rules

| rule | severity | what |
|---|---|---|
| `too-long` | error/warn | > ~1800 tokens warns, > ~4000 errors (penalty scales with size) |
| `secret` | error | API keys, tokens, private keys, hardcoded passwords |
| `conflict` | error | `always X` vs `never/don't X` |
| `no-commands` | warn | no build/test command found |
| `vague` | warn | "clean code", "best practices", "be careful", persona fluff |
| `duplicate` | warn | the same instruction twice |
| `shouting` | warn | lots of IMPORTANT / MUST / NEVER |
| `external-link` | info | "read https://..." (the agent may not fetch it) |
| `todo`, `caps-lines`, `no-structure`, `commands-not-code` | info | small stuff |

code blocks and headings are skipped, only actual instructions are checked. token count is an estimate (chars / 4).

the rules are opinionated. if you think one is wrong, open an issue, I'd honestly like to hear it.

## use as a library

```js
import { lint } from "agentfile-lint";
const { score, tokens, issues } = lint(text);
```

## license

MIT · made by [Alex Morgan](https://alexmorgan-ai.github.io) in Tel Aviv
