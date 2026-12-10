# Test and audit log

Each entry lists the date, what was run, the result, the root cause of any failure, and the fix.

## 2026-12-11: setup
- Toolchain: Node 22.23.5, pnpm 12.6.0, Vite 8.3.8, TypeScript 5.9.3, Vitest 5.1.0, Playwright 1.65.2.
- Every package was reused from the local pnpm store. Nothing new was downloaded except kokoro-js and its dependencies.
