# Contributing to TradeWise

Thanks for your interest in contributing to **TradeWise** — the autonomous Stellar trading agent that issues capped equity shares via Soroban, trades on the Stellar DEX (SDEX), and streams 7-decimal USDC dividends to shareholders.

---

## Drips Stellar Wave Contributions

TradeWise participates in **Drips Stellar Wave**. To contribute and earn Wave points smoothly:

1. **Browse Open Wave Issues:** Check GitHub Issues labeled `stellar-wave` or review the curated roadmap in [docs/WAVE_ISSUES.md](docs/WAVE_ISSUES.md). Issues are tiered by complexity:
   - `trivial` (**100 pts**) — starter tasks, unit tests, API metadata, and dashboard links (`good first issue`)
   - `medium` (**150 pts**) — Soroban contract extensions, multi-level SDEX math, and `/ipo` UI views
   - `high` (**200 pts**) — autonomous SDEX trading scripts, end-to-end Freighter signing, and dividend compounding
2. **Apply Before Coding:** Comment on the GitHub issue (or apply via the Drips Wave portal) with a brief 2–3 sentence implementation plan and wait to be assigned before starting work.
3. **One Issue Per PR:** Keep each pull request tightly scoped to a single assigned issue and include `Closes #<issue-number>` in the PR description.

---

## Development Workflow

1. Fork the repository and create a feature branch from `main`:
   ```bash
   git checkout -b feat/issue-<number>-short-description
   # or fix/issue-<number>-short-description, docs/issue-<number>-short-description
   ```
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Implement your changes and add/update tests covering every acceptance criterion in the issue.
4. Run the full local validation suite below and verify all checks pass.
5. Open a pull request referencing the issue (`Closes #<issue>`), summarizing your changes and test results.

---

## Local Validation Commands

Every pull request must pass both the Soroban Rust checks and the Next.js / TypeScript checks locally:

```bash
# 1. Soroban smart contract unit tests
cargo test --manifest-path stellar/Cargo.toml
# (or: pnpm soroban:test)

# 2. Soroban WASM contract build
cd stellar && stellar contract build && cd ..
# (or: pnpm soroban:build)

# 3. TypeScript typecheck, ESLint, Vitest unit tests, and Next.js production build
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

---

## Pull Request Checklist

- [ ] Assigned issue referenced with `Closes #<issue-number>`
- [ ] `pnpm soroban:test` (`cargo test --manifest-path stellar/Cargo.toml`) passes
- [ ] `pnpm soroban:build` (`cd stellar && stellar contract build`) succeeds
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass
- [ ] Tests added or updated for all new or changed behavior
- [ ] Documentation (`README.md`, `app/docs/page.tsx`) updated if contract methods or API routes changed
- [ ] No secrets, Stellar `S...` secret keys, or `.env.local` files committed

---

## Security

Please do not report vulnerabilities in public issues — see [SECURITY.md](SECURITY.md).

## Code of Conduct

Participation in this project is covered by the [Code of Conduct](CODE_OF_CONDUCT.md). Be kind and assume good faith.

## License

By contributing, you agree that your contributions are licensed under the project's MIT license (see [LICENSE](LICENSE)).
