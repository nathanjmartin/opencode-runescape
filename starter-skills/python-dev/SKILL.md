---
name: python-dev
description: Secure, idiomatic Python engineering and testing guidelines. Load when writing, refactoring, or reviewing Python code.
---
# Python Engineering & Security Checklist

Apply these rules whenever writing or reviewing Python code:

1. **Safe Subprocesses, Serialization & Inputs**
   - Never use `subprocess.run(..., shell=True)` with untrusted or interpolated strings. Always pass an explicit argument list (`["cmd", arg1, arg2]`) and set `check=True` + reasonable `timeout=...`.
   - Never use `eval`, `exec`, `pickle.loads`, or `yaml.load` on untrusted data. Use `json.loads`, `ast.literal_eval`, or `yaml.safe_load`.
   - Validate and normalize file paths with `pathlib.Path.resolve()` and verify `resolved.is_relative_to(base_dir)` before reading or writing user-supplied paths.
   - Use parameterized SQL queries (`cursor.execute("... WHERE id = ?", (val,))`), never f-strings.

2. **Clean Structure & Secrets**
   - Use type annotations on public functions and dataclasses/TypedDicts for structured records.
   - Avoid mutable default arguments (`def fn(items=None): items = items or []`).
   - Catch specific exceptions rather than bare `except:`.
   - Never log credentials, API keys, tokens, or raw auth headers; redact sensitive fields.

3. **Verification**
   - Write `pytest` tests covering happy paths, invalid inputs, and boundary conditions.
   - Run `pytest` and any configured linter/typechecker (`ruff`, `mypy`) before finishing.
