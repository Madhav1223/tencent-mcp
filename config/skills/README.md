# Skills — add `.md` files here

This folder is mounted **read-only** at `/app/config/skills` in the single-image container.
Any `.md` file you drop here is auto-discovered and injected into `GET /mcp/readme`
so agents get project knowledge without cold-start questions.

## Why `config/skills/` (recommended for single-image users)?
- **Same volume as `config/metadata.md`** — one bind mount `./config:/app/config:ro`, no extra compose volumes.
- Survives `docker pull` + rebuilds — operator-private, env-specific playbooks stay on host.
- No git churn — ideal for cost runbooks, SOPs, incident notes.

## When to use `skills/` in repo root instead?
- Shared, versioned skills you want in git and baked into the image (`COPY skills` in Dockerfile).
- Team templates (e.g., `skills/cost-optimization.md`, `skills/wedata-runbook.md`).

**Best practice:** Shared templates in `skills/`, env overrides in `config/skills/`. Runtime merges both, `config/skills/` wins if names collide.

## Format
```markdown
# my-skill
Describe when to use this skill, steps, gotchas.
Add LogQL, safety policy notes, or region hints.
```

Listed at `GET /mcp/readme` under "Current skills" and available to agents on next request (no restart).

Example: copy `skills/example.md` → `config/skills/my-team.md` and curl `http://localhost:8000/mcp/readme` to verify.
