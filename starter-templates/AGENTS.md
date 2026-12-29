# Project Instructions (`AGENTS.md`)

> Drop this file into the root of any work repo and fill in the bracketed sections.
> OpenCode automatically injects `AGENTS.md` into every agent (`developer`, `tester`, `reviewer`, `threat-modeler`) so they all share the same ground truth without needing a separate documentation agent.

## Overview
- **What this repo does:** [1–2 sentence summary of the service, CLI, or library]
- **Primary languages:** [e.g., C, Python 3.12, Bash]
- **Key directories:**
  - `src/` — [production code]
  - `tests/` — [unit, integration, and security tests]
  - `docs/` — [architecture notes, ADRs, runbooks]

## Build, Lint & Test Commands
- **Build:** `[e.g., cmake --build build]`
- **Unit tests:** `[e.g., pytest -q / ctest --output-on-failure]`
- **Sanitizers / Security checks:** `[e.g., ASAN/UBSAN command, shellcheck scripts/*.sh, bandit]`
- **Formatter / Linter:** `[e.g., ruff check . / clang-format]`

## Security Invariants (Non-Negotiable)
- All data stays local/offline; never add outbound telemetry or external network calls.
- Never commit secrets, keys, tokens, or real customer/prod data.
- Validate all external inputs at trust boundaries (CLI args, files, IPC/sockets, env vars).
- [Add any repo-specific auth, crypto, privilege, or compliance rules here.]

## Engineering Workflow Loop
1. For large or security-sensitive changes, switch to `threat-modeler` (`Tab`) first to outline trust boundaries and a plan.
2. Implement minimal, clean changes as `developer` (`Tab`), loading relevant skills (`c-safety`, `python-dev`, `bash-hardening`).
3. Run `@tester` to add edge-case tests and verify tests/sanitizers pass (without altering production code).
4. Run `@reviewer` for a fresh-context code & security diff review.
5. Address findings, re-verify tests, and update `README.md` or `docs/` if behavior changed.
