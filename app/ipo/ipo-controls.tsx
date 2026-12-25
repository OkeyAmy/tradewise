"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import WalletBar from "@/components/wallet-bar";
import {
  formatStroops,
  getStellarConfig,
  stellarExpertTxUrl,
} from "@/lib/stellar/config";
import type { ShareholderPositionView } from "@/lib/stellar/treasury";
import { signTransactionWithFreighter } from "@/lib/stellar/wallet";

export type IpoTxStage =
  | "Idle"
  | "Preparing"
  | "Signing"
  | "Submitting"
  | "Confirmed"
  | "Error";

const FLOW_STEPS: Array<Exclude<IpoTxStage, "Idle" | "Error">> = [
  "Preparing",
  "Signing",
  "Submitting",
  "Confirmed",
];

interface PrepareApiResponse {
  unsignedXdr?: string;
  networkPassphrase?: string;
  error?: string;
}

interface SubmitApiResponse {
  txHash?: string;
  status?: string;
  ledger?: number;
  explorerUrl?: string;
  shareholder?: ShareholderPositionView | null;
  error?: string;
}

export default function IpoControls({
  sharePriceStroops,
  quoteAssetCode,
  killed,
  contractConfigured,
}: {
  sharePriceStroops: string;
  quoteAssetCode: string;
  killed: boolean;
  contractConfigured: boolean;
}) {
  const router = useRouter();
  const [wallet, setWallet] = useState<string | null>(null);
  const [networkMismatch, setNetworkMismatch] = useState(false);
  const [numShares, setNumShares] = useState<number>(10);
  const [stage, setStage] = useState<IpoTxStage>("Idle");
  const [status, setStatus] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [explorerLink, setExplorerLink] = useState<string | null>(null);
  const [position, setPosition] = useState<ShareholderPositionView | null>(null);

  const busy =
    stage === "Preparing" || stage === "Signing" || stage === "Submitting";

  const totalCostStroops =
    BigInt(Math.max(0, Math.floor(numShares || 0))) * BigInt(sharePriceStroops);

  const refreshShareholderState = useCallback(async (addr: string) => {
    try {
      const res = await fetch(
        `/api/treasury?shareholder=${encodeURIComponent(addr)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        shareholder?: ShareholderPositionView;
      };
      if (data.shareholder) setPosition(data.shareholder);
    } catch {
      // Ignore transient read errors on initial wallet connect
    }
  }, []);

  const handleWalletConnect = useCallback(
    (nextWallet: string | null) => {
      setWallet(nextWallet);
      if (!nextWallet) {
        setPosition(null);
        return;
      }
      void refreshShareholderState(nextWallet);
    },
    [refreshShareholderState],
  );

  async function runIpoAction(
    prepareBody: Record<string, unknown>,
    signer: string,
    actionLabel: string,
  ) {
    setStage("Preparing");
    setStatus(`Preparing: assembling ${actionLabel} transaction on Soroban RPC…`);
    setTxHash(null);
    setExplorerLink(null);

    try {
      const prepRes = await fetch("/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(prepareBody),
      });
      const prepJson = (await prepRes.json()) as PrepareApiResponse;
      if (!prepRes.ok || !prepJson.unsignedXdr) {
        throw new Error(prepJson.error ?? `Failed to prepare ${actionLabel}.`);
      }

      setStage("Signing");
      setStatus(`Signing: approve ${actionLabel} in Freighter…`);
      const cfg = getStellarConfig();
      const signedXdr = await signTransactionWithFreighter(
        prepJson.unsignedXdr,
        prepJson.networkPassphrase ?? cfg.networkPassphrase,
        signer,
      );

      setStage("Submitting");
      setStatus(
        `Submitting: broadcasting ${actionLabel} & polling Soroban confirmation…`,
      );
      const subRes = await fetch("/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "submit_xdr",
          signedXdr,
          shareholder: signer,
        }),
      });
      const subJson = (await subRes.json()) as SubmitApiResponse;
      if (!subRes.ok || !subJson.txHash) {
        throw new Error(subJson.error ?? `Failed to confirm ${actionLabel}.`);
      }

      setTxHash(subJson.txHash);
      setExplorerLink(
        subJson.explorerUrl ?? stellarExpertTxUrl(subJson.txHash),
      );
      if (subJson.shareholder) {
        setPosition(subJson.shareholder);
      } else {
        await refreshShareholderState(signer);
      }
      setStage("Confirmed");
      const ledgerSuffix = subJson.ledger ? ` (ledger #${subJson.ledger})` : "";
      setStatus(`Confirmed: ${actionLabel} settled on Soroban${ledgerSuffix}.`);
      router.refresh();
    } catch (err) {
      setStage("Error");
      setStatus(
        `Error: ${err instanceof Error ? err.message : "Transaction failed."}`,
      );
    }
  }

  async function handleBuyShares() {
    if (!wallet) {
      setStage("Error");
      setStatus("Error: Connect Freighter first to purchase shares.");
      return;
    }
    if (networkMismatch) {
      setStage("Error");
      setStatus(
        "Error: Switch Freighter to match NEXT_PUBLIC_STELLAR_NETWORK before signing.",
      );
      return;
    }
    if (!contractConfigured) {
      setStage("Error");
      setStatus(
        "Error: Set NEXT_PUBLIC_TREASURY_CONTRACT_ID in .env.local to submit live Soroban transactions.",
      );
      return;
    }

    await runIpoAction(
      {
        action: "prepare_buy_shares",
        buyer: wallet,
        numShares: Math.floor(numShares),
      },
      wallet,
      `buy_shares(${Math.floor(numShares)})`,
    );
  }

  async function handleClaimDividend() {
    if (!wallet) {
      setStage("Error");
      setStatus("Error: Connect Freighter first to claim dividends.");
      return;
    }
    if (networkMismatch) {
      setStage("Error");
      setStatus(
        "Error: Switch Freighter to match NEXT_PUBLIC_STELLAR_NETWORK before signing.",
      );
      return;
    }
    if (!contractConfigured) {
      setStage("Error");
      setStatus(
        "Error: Set NEXT_PUBLIC_TREASURY_CONTRACT_ID in .env.local to claim live Soroban dividends.",
      );
      return;
    }

    await runIpoAction(
      { action: "prepare_claim_dividend", shareholder: wallet },
      wallet,
      "claim_dividend()",
    );
  }

  return (
    <div className="space-y-6">
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <div className="tag">Freighter Wallet</div>
            <h2 className="display text-2xl mt-0.5">Shareholder Actions</h2>
          </div>
          <WalletBar
            onConnect={handleWalletConnect}
            onNetworkMismatchChange={setNetworkMismatch}
          />
        </div>

        {wallet && position && (
          <div className="card-flat mb-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-(--color-muted)">Your Shares</div>
              <div className="stat-value-mono mt-1">
                {position.shares.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-(--color-muted)">Claimable Dividends</div>
              <div className="stat-value-mono mt-1 text-(--color-accent)">
                ${formatStroops(position.claimableDividendsStroops)}{" "}
                {quoteAssetCode}
              </div>
            </div>
            <div>
              <div className="text-(--color-muted)">Lifetime Claimed</div>
              <div className="stat-value-mono mt-1">
                ${formatStroops(position.claimedDividendsStroops)}{" "}
                {quoteAssetCode}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="card-flat space-y-4">
            <div className="tag">Primary IPO · Soroban `buy_shares`</div>
            <div className="flex items-center gap-3">
              <label htmlFor="num-shares" className="text-xs text-(--color-muted)">
                Shares
              </label>
              <input
                id="num-shares"
                type="number"
                min={1}
                max={10000}
                value={numShares}
                onChange={(e) => setNumShares(Number(e.target.value))}
                className="w-28"
              />
              <span className="text-xs text-(--color-muted)">
                = ${formatStroops(totalCostStroops)} {quoteAssetCode}
              </span>
            </div>
            <button
              type="button"
              onClick={handleBuyShares}
              disabled={busy || killed || numShares <= 0 || networkMismatch}
              className="btn btn-primary"
            >
              {killed ? "sales halted (kill switch)" : `buy ${numShares} shares`}
            </button>
          </div>

          <div className="card-flat space-y-4">
            <div className="tag">Pro-Rata Payout · Soroban `claim_dividend`</div>
            <p className="text-xs text-(--color-muted)">
              Withdraw your accrued 7-decimal {quoteAssetCode} dividends directly from
              the Soroban treasury. Claims remain open even if the emergency kill switch
              is triggered.
            </p>
            <button
              type="button"
              onClick={handleClaimDividend}
              disabled={busy || networkMismatch}
              className="btn"
            >
              claim {quoteAssetCode} dividends
            </button>
          </div>
        </div>

        {stage !== "Idle" && (
          <div className="mt-5 pt-4 border-t border-(--color-rule) space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-(--color-muted)">
              {FLOW_STEPS.map((step, idx) => (
                <span
                  key={step}
                  className={
                    stage === step
                      ? "text-(--color-accent) font-medium"
                      : "text-(--color-muted)"
                  }
                >
                  {step}
                  {idx < FLOW_STEPS.length - 1 ? " →" : ""}
                </span>
              ))}
              {stage === "Error" && (
                <span className="text-(--color-amber) font-medium">/ Error</span>
              )}
            </div>
            {status && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-(--color-fg)">{status}</span>
                {txHash && (
                  <a
                    href={explorerLink ?? stellarExpertTxUrl(txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="link"
                  >
                    view on stellar.expert →
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
