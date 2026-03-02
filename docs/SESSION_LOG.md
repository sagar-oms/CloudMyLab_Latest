# CloudMyLab — Session Log

Append-only. Never edit past entries.
Every AI agent session adds one entry at the TOP of the log using the template below.
This gives the next agent a precise handoff: what was done, what was tested, what's next.

---

## How to Add a Session Entry

Copy the template below, fill it in, and paste it ABOVE the previous entry.
Be specific — vague entries ("did some auth stuff") are useless to the next agent.

```markdown
---

## Session [N] — [YYYY-MM-DD] — [Agent: Codex / Gemini / Claude Code]

### What I was asked to do
[The task or week you were given at the start of this session]

### What I implemented
- [file/feature 1] — [one sentence on what it does]
- [file/feature 2] — [one sentence on what it does]

### Tests written
- [test file]: [what it covers, how many tests, pass/fail status]

### Commands to verify my work
```bash
# paste the exact commands another agent can run to verify this works
docker compose exec backend pytest apps/accounts/ -v
```

### What I left incomplete
- [thing 1] — [why it's incomplete, what's needed to finish]

### What the next session should do first
[Specific instruction — not "continue from where I left off" but exactly what to implement]

### Decisions I made (also add to docs/decisions/ if significant)
- [decision 1] — [why]

### Files I created or modified
- `backend/apps/accounts/models.py` — created
- `backend/apps/accounts/views.py` — created
- `backend/config/settings/base.py` — modified (added JWT config)

### Anything broken or surprising
- [issue or surprise] — [what happened, current status]
```

---

## Session Log (newest first)

_No sessions yet. First entry goes here._
