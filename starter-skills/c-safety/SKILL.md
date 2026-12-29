---
name: c-safety
description: Secure C/C++ coding, memory safety, bounds checks, and sanitizer verification guidelines. Load when writing, debugging, or reviewing C or C++ code.
---
# C / C++ Safety & Security Checklist

Apply these rules whenever writing or reviewing C/C++ code:

1. **Memory & Bounds Safety**
   - Never use `gets`, `strcpy`, `strcat`, `sprintf`, or unbounded `scanf("%s")`. Use `snprintf`, `strnlen`, `memcpy` with verified lengths, and explicit buffer capacities passed alongside pointers.
   - Check every `malloc`/`calloc`/`realloc` return value for `NULL`. Set freed pointers to `NULL` when ownership could outlive the block to prevent double-free and use-after-free.
   - Guard against integer overflow/underflow before allocation sizes (`if (n > SIZE_MAX / sizeof(*p))`) and index arithmetic.
   - Zeroize sensitive buffers (keys, passwords, tokens) with `explicit_bzero` / `memset_s` (or a volatile wipe loop) before freeing.

2. **Format Strings, Signedness & Undefined Behavior**
   - Always pass literal format strings (`printf("%s", user_str)`, never `printf(user_str)`).
   - Watch signed-to-unsigned conversions (`size_t` vs `ssize_t` / `int`) on syscall return values like `read()` or `recv()`.
   - Initialize all stack variables and structs (`struct foo x = {0};`).

3. **Compiler & Sanitizer Verification**
   - Build tests with warnings and sanitizers enabled whenever supported:
     ```bash
     cc -Wall -Wextra -Werror -Wformat=2 -Wconversion -fsanitize=address,undefined -g ...
     ```
   - Check exit paths to guarantee file descriptors, sockets, and heap allocations are released on error returns (single `goto cleanup;` pattern).
