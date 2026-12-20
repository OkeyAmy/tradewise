# TradeWise

> **Autonomous Stellar trading agent that issues capped equity shares via Soroban, trades on the Stellar DEX (SDEX), and streams 7-decimal USDC dividends to shareholders.**

Instead of renting an API key or trusting an opaque backtest, TradeWise sells capped equity shares directly from a Soroban treasury contract (`AgentTreasuryContract`) and logs every SDEX execution on-chain. Realized profits distribute pro-rata in native SEP-41 USDC via an O(1) MasterChef-style per-share accumulator, protected by an in-contract emergency kill switch that halts trading while keeping shareholder dividend claims permanently open.

---

## What It Does / Key Features

- **Capped On-Chain Equity Issuance:** `AgentTreasuryContract` (`stellar/contracts/agent-treasury`) sells fixed-price equity shares up to a hard `max_shares` cap in native SEP-41 USDC (7-decimal stroops).
- **O(1) Pro-Rata Dividend Accumulator:** Realized trading profits deposited by the operator via `distribute_dividend` accrue proportionally to every shareholder (`ACC_PRECISION = 1e12`), settling prior accruals automatically before any new share purchase so late buyers never dilute earlier rounds.
- **Immutable SDEX Trade Audit Trail:** Every autonomous SDEX execution is recorded via `record_trade` with pair, side (`buy`/`sell`), size, price, realized PnL, and a 32-byte `memo_hash`.
- **Fail-Safe Emergency Kill Switch:** Admin-triggered `trigger_kill_switch(admin, reason)` immediately halts new share purchases, trade logs, and dividend rounds while intentionally keeping `claim_dividend` callable so shareholders can always withdraw owed USDC.
- **Live Horizon SDEX Adapter:** `lib/stellar/sdex.ts` fetches live Stellar DEX order books, computes bid-ask spread in basis points, quotes spot executions, and constructs native `manageBuyOffer` operations.
- **Full-Stack Next.js App & Freighter Wallet UX:** Live trading dashboard (`/`), primary IPO & dividend claim portal (`/ipo`), Soroban ABI documentation (`/docs`), and typed JSON API routes (`/api/treasury`, `/api/sdex`, `/api/agent-card`).

---

## Why Stellar & Soroban

- **Dividends Without Gas Drag:** Stellar's 100-stroop (`0.00001 XLM`) base fee and low-cost Soroban state writes keep frequent, small pro-rata USDC claims economical for every shareholder.
- **Native Circle USDC (7 Decimals):** Share subscriptions, treasury accounting, and dividend payouts settle directly in SEP-41 Stellar USDC with zero wrapped bridges.
- **Deterministic Rust / Soroban Accounting:** Share issuance, O(1) dividend math, trade auditing, and the kill switch run inside a single audited Rust contract with overflow-checked `i128` arithmetic.
- **Native Spot Liquidity on SDEX:** The Stellar DEX provides non-custodial order-book liquidity with ~5-second finality directly queryable through Horizon.
- **Browser-Native Signing:** Shareholders connect with Freighter to purchase shares, inspect dividend rounds, and claim USDC directly from `/ipo`.

---

## Architecture

```mermaid
flowchart TB
  Shareholders["Shareholders (Freighter Wallet)<br/>components/wallet-bar.tsx · app/ipo/"] -->|"buy_shares / claim_dividend<br/>(SEP-41 USDC, 7 decimals)"| Contract["Soroban AgentTreasuryContract<br/>stellar/contracts/agent-treasury<br/>• Capped equity issuance<br/>• O(1) dividend accumulator<br/>• Immutable trade ledger<br/>• Emergency kill switch"]
  Runtime["Next.js App & Stellar Runtime<br/>app/api/{treasury,sdex,agent-card}"] -->|"record_trade / distribute_dividend<br/>& Soroban RPC reads"| Contract
  Runtime -->|"Orderbook & Spot Quotes<br/>lib/stellar/sdex.ts"| SDEX["Stellar DEX (SDEX)<br/>via Horizon API"]
  Runtime --> UI["Dashboard (/), IPO (/ipo), Docs (/docs)"]
```

### Repository Module Map

| Path                                      | Purpose                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| `stellar/contracts/agent-treasury/`       | Soroban Rust contract (`AgentTreasuryContract`) and comprehensive unit tests      |
| `app/page.tsx`                            | Live Stellar dashboard (SDEX order book + Soroban trade audit feed)               |
| `app/ipo/`                                | Primary share sale & USDC dividend claim UI with Freighter wallet controls        |
| `app/docs/page.tsx`                       | Soroban ABI & Stellar runtime developer reference                                 |
| `app/api/{treasury,sdex,agent-card}/`     | Next.js route handlers backed by Soroban RPC and Horizon                          |
| `lib/stellar/config.ts`                   | Network config, 7-decimal stroops formatting, Stellar Expert URL helpers          |
| `lib/stellar/sdex.ts`                     | Horizon SDEX order-book fetcher, spread/quote math, `manageBuyOffer` builder      |
| `lib/stellar/treasury.ts`                 | Soroban RPC state reader & unsigned XDR transaction builders                      |
| `lib/stellar/wallet.ts`                   | Freighter wallet connector & Ed25519 keypair helpers                              |
| `components/`                             | Shared navigation (`site-nav.tsx`) and Freighter wallet bar (`wallet-bar.tsx`)    |
| `scripts/gen-keypairs.ts`                 | Stellar Testnet keypair generator + Friendbot funder                              |
| `tests/stellar.test.ts`                   | Vitest unit test suite for Stellar helpers, stroops math, and SDEX quotes         |

---

## Soroban Smart Contract Reference

**Contract:** `AgentTreasuryContract` (`stellar/contracts/agent-treasury/src/lib.rs`)  
**SDK:** `soroban-sdk = "23"` (operates on any SEP-41 quote asset such as Stellar USDC or XLM SAC)

### Exported Functions

| Function | Caller / Auth | Description |
| -------- | ------------- | ----------- |
| `initialize(admin, operator, quote_asset, share_price_stroops, max_shares)` | Deployer | One-time setup of admin, SDEX operator, SEP-41 quote asset, share price, and hard share cap. |
| `buy_shares(buyer, num_shares) -> Result<i128, TreasuryError>` | `buyer` | Transfers SEP-41 quote asset into treasury, settles prior dividends, credits shares, emits `SharesPurchased`. |
| `distribute_dividend(operator, total_amount_stroops) -> Result<u64, TreasuryError>` | `operator` | Deposits realized profit into the treasury, increments `AccDividendPerShare`, stores `DividendRound`, emits `DividendDistributed`. |
| `claim_dividend(shareholder) -> Result<i128, TreasuryError>` | `shareholder` | Transfers all owed quote asset to `shareholder`, emits `DividendClaimed`. **Remains open even when killed.** |
| `record_trade(operator, pair, side, size_stroops, price_stroops, pnl_stroops, memo_hash) -> Result<u64, TreasuryError>` | `operator` | Logs an SDEX execution on-chain while active, updates `total_realized_pnl`, emits `TradeRecorded`. |
| `trigger_kill_switch(admin, reason)` | `admin` | Halts new sales, trades, and distributions while keeping `claim_dividend` open; emits `KillSwitchTriggered`. |
| `is_killed()` / `get_config()` / `get_shareholder(shareholder)` | Read-only | Query kill-switch state, treasury metrics, and per-shareholder shares / claimable / claimed dividends. |
| `get_trade(trade_id)` / `trade_count()` / `get_dividend_round(round_id)` / `dividend_round_count()` | Read-only | Query immutable trade records and historical dividend rounds. |

### Contract Test & Build Commands

```bash
# Run Soroban contract unit tests
cargo test --manifest-path stellar/Cargo.toml
# (or: pnpm soroban:test)

# Compile optimized Soroban WASM artifact
cd stellar && stellar contract build
# (or: pnpm soroban:build)
```

---

## Quickstart & Verification

### Prerequisites

- **Node.js 20+** and **pnpm**
- **Rust** toolchain (`wasm32v1-none` target) and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli)

### 1. Install & Run Locally

```bash
pnpm install
cp .env.example .env.local
pnpm dev                        # http://localhost:3000
```

### 2. Generate & Fund Testnet Keypairs (Optional)

```bash
pnpm gen-keypairs -- --fund
```

### 3. Full Verification Suite

```bash
# Soroban smart contract unit tests & WASM build
pnpm soroban:test
pnpm soroban:build

# TypeScript typecheck, ESLint, Vitest unit suite, and Next.js production build
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

---

## Drips Stellar Wave Roadmap


| Tier | Points | Count | Focus Areas |
| ---- | ------ | ----- | ----------- |
| **Trivial** (`trivial`, `good first issue`) | 100 pts | 3 | `sdex.ts` unit test coverage, Stellar Expert links on dashboard trade audit, `/api/agent-card` contract/kill-switch metadata |
| **Medium** (`medium`) | 150 pts | 4 | `transfer_shares` & `update_operator` in Soroban, treasury `withdraw_capital` & `set_share_price`, multi-level SDEX slippage quotes, `/ipo` shareholder lookup & dividend table |
| **High** (`high`) | 200 pts | 3 | Autonomous SDEX operator runner (`scripts/run-trader.ts`), end-to-end Freighter signing & RPC polling on `/ipo`, on-chain dividend compounding (`compound_dividend`) |

See [CONTRIBUTING.md](CONTRIBUTING.md) for Drips Wave application rules and PR validation requirements.

---

## License

MIT — see [LICENSE](LICENSE).
