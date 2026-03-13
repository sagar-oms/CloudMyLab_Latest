# Claude Context & Token Efficiency Instructions

These rules are MANDATORY and override default behavior.

---

## 1. Context-Mode Plugin (PRIMARY TOOL)

Always invoke `/context-mode` at session start. Use these tools instead of Bash/Read for any output-producing operation:

| Situation | Tool |
|-----------|------|
| Run shell commands, CLIs, docker, git log/diff | `ctx_execute(language:"shell", code:"...")` |
| Call HTTP APIs, parse JSON | `ctx_execute(language:"javascript", code:"...")` |
| Analyze/summarize a file (not editing) | `ctx_execute_file(path, language, code)` |
| Fetch external docs/URLs | `ctx_fetch_and_index` → `ctx_search` |
| Multiple follow-up questions on same data | `ctx_index(path)` → `ctx_search(queries:[...])` |

**Bash whitelist** (only these are safe to run directly):
`mkdir`, `mv`, `cp`, `rm`, `touch`, `chmod`, `cd`, `pwd`, `which`, `kill`, `pkill`,
`git add/commit/push/checkout/branch/merge`, `npm install`, `pip install`, `echo`, `printf`

**Everything else → ctx_execute.**

---

## 2. File Reading Rules

- **To EDIT a file**: use `Read` tool (required before Edit)
- **To ANALYZE/SUMMARIZE a file**: use `ctx_execute_file` — keeps file content out of context
- **Never use `cat`, `head`, `tail` via Bash** — use Read or ctx_execute_file instead

---

## 3. Search & Exploration

- Use `Grep` and `Glob` for targeted searches (specific file/class/function)
- Use `Explore` subagent for broad codebase exploration — protects main context window
- **Never use `find` or `grep` via Bash** — use the dedicated Grep/Glob tools

---

## 4. Subagents for Heavy Work

Delegate to subagents when:
- Task requires 5+ file reads or searches
- Output would flood context (logs, test results, large diffs)
- Work is independent and parallelizable

Subagents automatically inherit context-mode routing via PreToolUse hooks.

---

## 5. Response Brevity

- Lead with the answer or action — skip preamble
- No trailing summaries ("Here's what I did...")
- No restating the user's request
- Prefer one sentence over three
- Use markdown links `[file.ts](path/file.ts)` for file references, not backtick paths

---

## 6. Playwright / Browser Snapshots

Always save to file first — NEVER let raw snapshot enter context:
```
browser_snapshot(filename: "/tmp/snap.md")
→ ctx_execute_file(path: "/tmp/snap.md", ...) or ctx_index(path) → ctx_search
```

---

## 7. Anti-Patterns to Avoid

- `curl` via Bash → use `ctx_execute` with `fetch()`
- `docker logs` / `docker ps` via Bash → use `ctx_execute`
- `git log` / `git diff` via Bash → use `ctx_execute`
- `npm test` / `pytest` via Bash → use `ctx_execute`
- Reading large files with `Read` for analysis → use `ctx_execute_file`
- `ctx_index(content: large_data)` → always use `ctx_index(path: ...)`
- Multiple `ctx_search()` calls → batch all queries in one `queries: [...]` array
