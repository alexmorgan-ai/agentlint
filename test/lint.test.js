import { test } from "node:test";
import assert from "node:assert/strict";
import { lint } from "../src/lint.js";

const rules = (t) => lint(t).issues.map((i) => i.rule);

test("good file scores high", () => {
  const r = lint(`# Project\n\n## Commands\n- build: \`pnpm build\`\n- test: \`pnpm test\`\n\n## Rules\n- use zod for validation at API boundaries\n- don't edit files in src/generated/\n- keep components under 200 lines\n`);
  assert.ok(r.score >= 90, `score ${r.score}`);
});

test("catches secrets", () => assert.ok(rules("API_KEY = sk-proj-abcdefghijklmnopqrstuvwxyz123456").includes("secret")));
test("catches vague advice", () => assert.ok(rules("Always write clean code and follow best practices.").includes("vague")));
test("catches always/never conflict", () => assert.ok(rules("Always use semicolons.\nNever use semicolons in new files.").includes("conflict")));
test("catches duplicates", () => assert.ok(rules("Run the full test suite before you commit anything.\nRun the full test suite before you commit anything.").includes("duplicate")));
test("missing commands", () => assert.ok(rules("# x\n\nbe nice\nwrite tests\nuse types\nsmall PRs\n").includes("no-commands")));
test("long file", () => assert.ok(rules("word ".repeat(5000)).includes("too-long")));
