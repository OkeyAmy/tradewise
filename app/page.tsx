import Link from "next/link";
import SiteNav from "@/components/site-nav";
import WalletBar from "@/components/wallet-bar";
import {
  formatStroops,
  getStellarConfig,
  shortenStellarKey,
  stellarExpertAccountUrl,
  stellarExpertContractUrl,
} from "@/lib/stellar/config";
import { fetchSdexOrderbook } from "@/lib/stellar/sdex";
import { getTreasurySnapshot } from "@/lib/stellar/treasury";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const cfg = getStellarConfig();
  const [treasury, sdex] = await Promise.all([
    getTreasurySnapshot(),
    fetchSdexOrderbook(),
  ]);

  const sharesSold = treasury.config.totalSharesSold;
  const maxShares = treasury.config.maxShares;
  const sharePrice = BigInt(treasury.config.sharePriceStroops);
  const treasuryCapitalStroops = BigInt(sharesSold) * sharePrice;
  const dividendsStroops = BigInt(treasury.config.totalDividendsDistributedStroops);
  const pnlStroops = BigInt(treasury.config.totalRealizedPnlStroops);

  const tickerItems = [
    `STELLAR ${cfg.network.toUpperCase()}`,
    `SDEX ${sdex.pair} MID $${sdex.midPrice.toFixed(4)} (${sdex.spreadBps} bps)`,
    `TREASURY ${formatStroops(treasuryCapitalStroops)} ${treasury.quoteAssetCode}`,
    `SHARES ${sharesSold.toLocaleString()} / ${maxShares.toLocaleString()}`,
    `DIVIDENDS ${formatStroops(dividendsStroops)} ${treasury.quoteAssetCode}`,
    `KILL SWITCH ${treasury.config.killed ? "TRIGGERED" : "ARMED"}`,
  ];

  return (
    <div className="max-w-5xl mx-auto px-5 pb-20">
      <SiteNav active="dashboard" />

      {/* Live Stellar ticker */}
      <div className="overflow-hidden border-y border-(--color-rule) py-2 mb-8 text-[11px] tracking-widest uppercase text-(--color-muted)">
        <div className="ticker">
          {[...tickerItems, ...tickerItems].map((item, idx) => (
            <span key={idx}>{item}</span>
          ))}
        </div>
      </div>

      {/* Header */}
      <header className="mb-10 reveal reveal-1">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <span
              className={`pill ${
                treasury.config.killed ? "pill-warn" : "pill-live"
              }`}
            >
              <span className="dot dot-pulse" />
              {treasury.config.killed ? "kill switch active" : "agent operational"}
            </span>
            <span className="pill pill-idle">
              {treasury.source === "soroban-live" ? "soroban rpc" : "testnet demo"}
            </span>
            <span className="pill pill-idle">
              {sdex.source === "horizon-live" ? "horizon sdex live" : "sdex reference"}
            </span>
          </div>
          <WalletBar />
        </div>

        <h1 className="display text-4xl sm:text-5xl font-light leading-tight mb-3">
          Autonomous equity on <span className="display-italic text-(--color-accent)">Stellar</span>.
        </h1>
        <p className="text-(--color-muted) max-w-2xl">
          TradeWise issues on-chain shares via a Soroban treasury contract, executes spot
          spread strategies on the Stellar DEX (SDEX), and streams 7-decimal{" "}
          {treasury.quoteAssetCode} dividends pro-rata to every shareholder—guarded by an
          in-contract emergency kill switch.
        </p>
      </header>

      {/* KPI Grid */}
      <section className="stat-grid mb-10 reveal reveal-2">
        <div className="stat-cell">
          <div className="stat-label">Treasury Capital</div>
          <div className="stat-value">
            ${formatStroops(treasuryCapitalStroops)}
          </div>
          <div className="text-xs text-(--color-muted) mt-1">
            {treasury.quoteAssetCode} · 7 decimals
          </div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Shares Issued</div>
          <div className="stat-value">
            {sharesSold.toLocaleString()}
            <span className="text-base text-(--color-muted)">
              /{maxShares.toLocaleString()}
            </span>
          </div>
          <div className="text-xs text-(--color-muted) mt-1">
            ${formatStroops(sharePrice)} / share
          </div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Realized PnL</div>
          <div className="stat-value stat-value-accent">
            {pnlStroops >= 0n ? "+" : ""}${formatStroops(pnlStroops)}
          </div>
          <div className="text-xs text-(--color-muted) mt-1">
            {treasury.trades.length} audited fills
          </div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Dividends Streamed</div>
          <div className="stat-value stat-value-amber">
            ${formatStroops(dividendsStroops)}
          </div>
          <div className="text-xs text-(--color-muted) mt-1">
            {treasury.dividendRounds.length} rounds · 100 stroop fee
          </div>
        </div>
      </section>

      {/* Two-column: SDEX Orderbook + Soroban Contract Metadata */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10 reveal reveal-3">
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="tag">Stellar DEX (SDEX)</div>
              <h2 className="display text-2xl mt-0.5">{sdex.pair} Orderbook</h2>
            </div>
            <div className="text-right text-xs">
              <div className="text-(--color-accent)">
                mid ${sdex.midPrice.toFixed(4)}
              </div>
              <div className="text-(--color-muted)">spread {sdex.spreadBps} bps</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="tag mb-2 text-(--color-accent)">Bids (Buy XLM)</div>
              {sdex.bids.map((lvl, idx) => (
                <div
                  key={idx}
                  className="flex justify-between py-1 border-b border-(--color-rule)"
                >
                  <span className="text-(--color-accent)">
                    ${lvl.price.toFixed(4)}
                  </span>
                  <span className="text-(--color-muted)">
                    {lvl.amount.toLocaleString(undefined, {
                      maximumFractionDigits: 0,
                    })}{" "}
                    XLM
                  </span>
                </div>
              ))}
            </div>
            <div>
              <div className="tag mb-2 text-(--color-amber)">Asks (Sell XLM)</div>
              {sdex.asks.map((lvl, idx) => (
                <div
                  key={idx}
                  className="flex justify-between py-1 border-b border-(--color-rule)"
                >
                  <span className="text-(--color-amber)">
                    ${lvl.price.toFixed(4)}
                  </span>
                  <span className="text-(--color-muted)">
                    {lvl.amount.toLocaleString(undefined, {
                      maximumFractionDigits: 0,
                    })}{" "}
                    XLM
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card flex flex-col justify-between">
          <div>
            <div className="tag">Soroban Contract</div>
            <h2 className="display text-2xl mt-0.5 mb-4">agent-treasury</h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-(--color-rule)">
                <span className="text-(--color-muted)">Network</span>
                <span>Stellar {cfg.network}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-(--color-rule)">
                <span className="text-(--color-muted)">Contract ID</span>
                {treasury.contractId ? (
                  <a
                    href={stellarExpertContractUrl(treasury.contractId, cfg)}
                    target="_blank"
                    rel="noreferrer"
                    className="link"
                  >
                    {shortenStellarKey(treasury.contractId, 6)}
                  </a>
                ) : (
                  <span className="text-(--color-muted)">
                    set NEXT_PUBLIC_TREASURY_CONTRACT_ID
                  </span>
                )}
              </div>
              <div className="flex justify-between py-1 border-b border-(--color-rule)">
                <span className="text-(--color-muted)">Quote Asset</span>
                <a
                  href={stellarExpertAccountUrl(cfg.quoteAssetIssuer, cfg)}
                  target="_blank"
                  rel="noreferrer"
                  className="link"
                >
                  {cfg.quoteAssetCode} ({shortenStellarKey(cfg.quoteAssetIssuer, 4)})
                </a>
              </div>
              <div className="flex justify-between py-1 border-b border-(--color-rule)">
                <span className="text-(--color-muted)">Kill Switch</span>
                <span
                  className={
                    treasury.config.killed
                      ? "text-(--color-danger)"
                      : "text-(--color-accent)"
                  }
                >
                  {treasury.config.killed
                    ? `TRIGGERED (${treasury.config.killReason})`
                    : "ARMED · ACTIVE"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 mt-6">
            <Link href="/ipo" className="btn btn-primary">
              buy shares & claim dividends →
            </Link>
            <Link href="/docs" className="btn">
              contract interface
            </Link>
          </div>
        </div>
      </section>

      {/* On-chain Soroban Trade Audit Log */}
      <section className="card-flat reveal reveal-4">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="tag">On-Chain Audit Trail</div>
            <h2 className="display text-2xl mt-0.5">Recorded SDEX Trades</h2>
          </div>
          <span className="text-xs text-(--color-muted)">
            Soroban `record_trade` ledger entries
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-(--color-rule) text-(--color-muted) uppercase tracking-wider">
                <th className="py-2 pr-4">#</th>
                <th className="py-2 pr-4">Pair</th>
                <th className="py-2 pr-4">Side</th>
                <th className="py-2 pr-4">Size</th>
                <th className="py-2 pr-4">Price</th>
                <th className="py-2 pr-4">Realized PnL</th>
                <th className="py-2">Memo Hash</th>
              </tr>
            </thead>
            <tbody>
              {treasury.trades.map((t) => {
                const pnl = BigInt(t.pnlStroops);
                return (
                  <tr key={t.id} className="border-b border-(--color-rule)">
                    <td className="py-2.5 pr-4 text-(--color-muted)">#{t.id}</td>
                    <td className="py-2.5 pr-4 font-semibold">
                      {t.pair.replace("_", "/")}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={
                          t.side === "buy"
                            ? "text-(--color-accent)"
                            : "text-(--color-amber)"
                        }
                      >
                        {t.side.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">
                      ${formatStroops(t.sizeStroops)}
                    </td>
                    <td className="py-2.5 pr-4">
                      ${formatStroops(t.priceStroops, 4)}
                    </td>
                    <td
                      className={`py-2.5 pr-4 ${
                        pnl >= 0n
                          ? "text-(--color-accent)"
                          : "text-(--color-danger)"
                      }`}
                    >
                      {pnl >= 0n ? "+" : ""}${formatStroops(pnl)}
                    </td>
                    <td className="py-2.5 text-(--color-muted)">
                      {t.memoHash.slice(0, 12)}…{t.memoHash.slice(-6)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
