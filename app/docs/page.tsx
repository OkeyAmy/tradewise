import SiteNav from "@/components/site-nav";

const CONTRACT_METHODS = [
  {
    name: "initialize(admin, operator, quote_asset, share_price_stroops, max_shares)",
    role: "One-time setup",
    summary:
      "Configures the admin, autonomous SDEX operator, SEP-41 quote asset (USDC/XLM), 7-decimal share price, and hard share cap.",
  },
  {
    name: "buy_shares(buyer, num_shares)",
    role: "Public",
    summary:
      "Transfers SEP-41 quote asset from buyer into the Soroban treasury, settles prior dividends, credits shares, and emits SharesPurchased.",
  },
  {
    name: "distribute_dividend(operator, total_amount_stroops)",
    role: "Operator",
    summary:
      "Transfers realized SDEX profit into the treasury, increments the O(1) per-share accumulator, records a DividendRound, and emits DividendDistributed.",
  },
  {
    name: "claim_dividend(shareholder)",
    role: "Shareholder (always open)",
    summary:
      "Transfers owed 7-decimal quote asset dividends to the shareholder and emits DividendClaimed. Remains open even after the kill switch trips.",
  },
  {
    name: "record_trade(operator, pair, side, size_stroops, price_stroops, pnl_stroops, memo_hash)",
    role: "Operator (active only)",
    summary:
      "Writes an immutable on-chain trade audit entry for every SDEX fill, updates realized PnL, and emits TradeRecorded.",
  },
  {
    name: "trigger_kill_switch(admin, reason) / is_killed()",
    role: "Admin",
    summary:
      "In-contract emergency circuit breaker that halts new share purchases, trade recordings, and dividend distributions while preserving shareholder claims.",
  },
];

export default function DocsPage() {
  return (
    <div className="max-w-5xl mx-auto px-5 pb-20">
      <SiteNav active="docs" />

      <header className="mb-8 reveal reveal-1">
        <div className="tag mb-2">Stellar Architecture & Soroban ABI</div>
        <h1 className="display text-4xl font-light mb-2">
          Soroban <span className="display-italic text-(--color-accent)">Reference</span>
        </h1>
        <p className="text-(--color-muted) max-w-2xl">
          TradeWise is built 100% natively on Stellar: Rust/Soroban smart contracts for
          equity & dividends, Stellar DEX (SDEX) via Horizon for spot execution, and
          Freighter for browser signing.
        </p>
      </header>

      <section className="card mb-8 reveal reveal-2">
        <div className="tag mb-1">stellar/contracts/agent-treasury</div>
        <h2 className="display text-2xl mb-4">Contract Interface</h2>
        <div className="space-y-4">
          {CONTRACT_METHODS.map((fn) => (
            <div
              key={fn.name}
              className="pb-4 border-b border-(--color-rule) last:border-b-0 last:pb-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <code className="text-xs text-(--color-accent)">{fn.name}</code>
                <span className="pill pill-idle">{fn.role}</span>
              </div>
              <p className="text-xs text-(--color-muted)">{fn.summary}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="card-flat reveal reveal-3">
        <div className="tag mb-1">API Endpoints</div>
        <h2 className="display text-2xl mb-4">Stellar Runtime Routes</h2>
        <ul className="space-y-2 text-xs">
          <li className="flex justify-between py-1.5 border-b border-(--color-rule)">
            <code className="text-(--color-accent)">GET /api/treasury</code>
            <span className="text-(--color-muted)">
              Soroban agent-treasury config, dividend rounds, and trade audit log
            </span>
          </li>
          <li className="flex justify-between py-1.5 border-b border-(--color-rule)">
            <code className="text-(--color-accent)">GET /api/sdex</code>
            <span className="text-(--color-muted)">
              Live Stellar Horizon SDEX XLM/USDC orderbook depth & spot quote
            </span>
          </li>
          <li className="flex justify-between py-1.5">
            <code className="text-(--color-accent)">GET /api/agent-card</code>
            <span className="text-(--color-muted)">
              Stellar-native agent metadata, quote asset, and Soroban contract status
            </span>
          </li>
        </ul>
      </section>
    </div>
  );
}
