---
summary: "Path-scoped RWX permissions for file and exec tools"
read_when:
  - Restricting which paths an agent can read, write, or execute
  - Configuring per-agent filesystem access policies
  - Hardening single-OS-user gateway deployments
title: "Access Policy"
---

# Access policy

Access policy lets you restrict what paths an agent can **read**, **write**, or **execute** — independently of which binary is running. It enforces at two layers: the tool layer (read/write/edit/exec tools) and, on macOS, the OS layer via `sandbox-exec`.

## Why this exists

The exec allowlist controls _which binaries_ an agent can run, but it cannot restrict _which paths_ those binaries touch. A permitted `/bin/ls` on `~/workspace` is equally permitted on `~/.ssh`. Access policy closes that gap by scoping permissions to path patterns instead of binary names.

## Config file

Access policy is configured in a **sidecar file** separate from `openclaw.json`:

```
~/.openclaw/access-policy.json
```

The file is **optional** — if absent, all operations pass through unchanged (a warning is logged). No restart is required when the file changes; it is read fresh on each agent turn.

## Format

```json
{
  "version": 1,
  "base": {
    "rules": {
      "/**": "r--",
      "/tmp/": "rwx",
      "~/": "rw-",
      "~/dev/": "rwx"
    },
    "deny": ["~/.ssh/", "~/.aws/", "~/.openclaw/credentials/"],
    "default": "---"
  },
  "agents": {
    "myagent": { "rules": { "~/private/": "rw-" } }
  }
}
```

### Permission strings

Each rule value is a three-character string — one character per operation:

| Position | Letter    | Meaning                  |
| -------- | --------- | ------------------------ |
| 0        | `r` / `-` | Read allowed / denied    |
| 1        | `w` / `-` | Write allowed / denied   |
| 2        | `x` / `-` | Execute allowed / denied |

Examples: `"rwx"` (full access), `"r--"` (read only), `"r-x"` (read + exec), `"---"` (deny all).

### Pattern syntax

- Patterns are path globs: `*` matches within a segment, `**` matches any depth.
- Trailing `/` is shorthand for `/**` — e.g. `"/tmp/"` matches everything under `/tmp`.
- `~` expands to the OS home directory (not `OPENCLAW_HOME`).
- On macOS, `/tmp`, `/var`, and `/etc` are transparently normalized from their `/private/*` real paths.

### Precedence

1. **`deny`** — always blocks, regardless of rules. Additive across layers — cannot be removed by agent overrides.
2. **`rules`** — longest matching glob wins (most specific pattern takes priority).
3. **`default`** — catch-all for unmatched paths. Omitting it is equivalent to `"---"`.

## Layers

```
base → agents["myagent"]
```

- **`base`** — applies to all agents. Deny entries here can never be overridden.
- **`agents`** — per-agent overrides. Each agent block is merged on top of `base`: deny is additive, rules are shallow-merged (agent wins on collision), default is agent-wins if set.

## Enforcement

### Tool layer

Every read, write, edit, and exec tool call checks the resolved path against the active policy before executing. A denied path throws immediately — the operation never reaches the OS.

### OS layer (macOS)

On macOS, exec commands are additionally wrapped with `sandbox-exec` using a generated Seatbelt (SBPL) profile derived from the policy. This catches paths that expand at runtime (e.g. `cat $HOME/.ssh/id_rsa`) that config-level heuristics cannot intercept.

On Linux, a `bwrap` (bubblewrap) wrapper is generated instead.

## Validation

If the file exists but cannot be parsed, or contains structural errors (wrong nesting, misplaced keys), a clear error is logged and **enforcement is disabled** until the file is fixed:

```
[access-policy] Cannot parse ~/.openclaw/access-policy.json: ...
[access-policy] Permissions enforcement is DISABLED until the file is fixed.
```

Common mistakes caught by the validator:

- `rules`, `deny`, or `default` placed at the top level instead of under `base`
- Permission strings that are not exactly 3 characters (`"rwx"`, `"r--"`, `"---"`, etc.)
- Empty deny entries

## Related

- [Exec approvals](/tools/exec-approvals) — allowlist-based exec gating (complements access policy)
- [Exec tool](/tools/exec) — exec tool reference
