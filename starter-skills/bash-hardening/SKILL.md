---
name: bash-hardening
description: Defensive Bash and POSIX shell scripting guidelines with quoting, strict mode, temp-file safety, and ShellCheck verification. Load when writing or reviewing shell scripts.
---
# Bash Hardening Checklist

Apply these rules whenever writing or reviewing `.sh` / Bash scripts:

1. **Strict Mode & Quoting**
   - Start Bash scripts with:
     ```bash
     #!/usr/bin/env bash
     set -euo pipefail
     ```
   - Double-quote **every** variable expansion (`"$var"`, `"${arr[@]}"`) to prevent word splitting and globbing bugs.
   - Use `[[ ... ]]` instead of `[ ... ]` in Bash, and `--` before untrusted arguments (`rm -f -- "$target"`, `grep -F -- "$pattern" "$file"`).

2. **Safe Temp Files, Cleanup & Injection Prevention**
   - Create temporary files/dirs with `mktemp` / `mktemp -d` and register a `trap` to clean them up on `EXIT`.
   - Never pass untrusted input into `eval`, `sh -c`, or unquoted `ssh` commands.
   - Avoid parsing `ls` output; iterate safely with globs (`for f in ./*.log; do [ -e "$f" ] || continue; ...`) or `find ... -print0 | while IFS= read -r -d '' f; do ...`.

3. **Verification**
   - Run `shellcheck <script>` (and `bash -n <script>` for syntax checking) whenever available.
