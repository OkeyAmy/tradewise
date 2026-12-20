import SiteNav from "@/components/site-nav";
import { formatStroops } from "@/lib/stellar/config";
import { getTreasurySnapshot } from "@/lib/stellar/treasury";
import IpoControls from "./ipo-controls";

export const dynamic = "force-dynamic";

export default async function IpoPage() {
  const treasury = await getTreasurySnapshot();
  const { config, dividendRounds, quoteAssetCode } = treasury;
  const remaining = Math.max(0, config.maxShares - config.totalSharesSold);

  return (
    <div className="max-w-5xl mx-auto px-5 pb-20">
      <SiteNav active="ipo" />

      <header className="mb-8 reveal reveal-1">
        <div className="tag mb-2">Soroban Primary Issuance & Revenue Splitter</div>
        <h1 className="display text-4xl font-light mb-2">
          IPO & <span className="display-italic text-(--color-accent)">Dividends</span>
        </h1>
        <p className="text-(--color-muted) max-w-2xl">
          Every share is backed by the Soroban `agent-treasury` contract and receives
          pro-rata {quoteAssetCode} payouts from SDEX trading profits via an O(1)
          per-share accumulator.
        </p>
      </header>

      <section className="stat-grid mb-8 reveal reveal-2">
        <div className="stat-cell">
          <div className="stat-label">Share Price</div>
          <div className="stat-value">
            ${formatStroops(config.sharePriceStroops)}
          </div>
          <div className="text-xs text-(--color-muted) mt-1">{quoteAssetCode}</div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Shares Sold</div>
          <div className="stat-value">{config.totalSharesSold.toLocaleString()}</div>
          <div className="text-xs text-(--color-muted) mt-1">
            {remaining.toLocaleString()} remaining
          </div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Total Dividends</div>
          <div className="stat-value stat-value-amber">
            ${formatStroops(config.totalDividendsDistributedStroops)}
          </div>
          <div className="text-xs text-(--color-muted) mt-1">
            {dividendRounds.length} rounds
          </div>
        </div>
        <div className="stat-cell">
          <div className="stat-label">Emergency Kill Switch</div>
          <div
            className={`stat-value-mono mt-2 ${
              config.killed ? "text-(--color-danger)" : "text-(--color-accent)"
            }`}
          >
            {config.killed ? "TRIGGERED" : "ARMED"}
          </div>
          <div className="text-xs text-(--color-muted) mt-1">
            claims always open
          </div>
        </div>
      </section>

      <section className="mb-10 reveal reveal-3">
        <IpoControls
          sharePriceStroops={config.sharePriceStroops}
          quoteAssetCode={quoteAssetCode}
          killed={config.killed}
          contractConfigured={Boolean(treasury.contractId)}
        />
      </section>

      <section className="card-flat reveal reveal-4">
        <div className="tag mb-1">Distribution Ledger</div>
        <h2 className="display text-2xl mb-4">Dividend Rounds</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-(--color-rule) text-(--color-muted) uppercase tracking-wider">
                <th className="py-2 pr-4">Round</th>
                <th className="py-2 pr-4">Total Distributed</th>
                <th className="py-2 pr-4">Eligible Shares</th>
                <th className="py-2">Per Share ({quoteAssetCode})</th>
              </tr>
            </thead>
            <tbody>
              {dividendRounds.map((round) => {
                const perShareStroops =
                  round.totalSharesAtRound > 0
                    ? BigInt(round.totalAmountStroops) /
                      BigInt(round.totalSharesAtRound)
                    : 0n;
                return (
                  <tr
                    key={round.roundId}
                    className="border-b border-(--color-rule)"
                  >
                    <td className="py-2.5 pr-4 text-(--color-muted)">
                      #{round.roundId}
                    </td>
                    <td className="py-2.5 pr-4 text-(--color-amber)">
                      ${formatStroops(round.totalAmountStroops)} {quoteAssetCode}
                    </td>
                    <td className="py-2.5 pr-4">
                      {round.totalSharesAtRound.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-(--color-accent)">
                      ${formatStroops(perShareStroops, 4)}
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
