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

const STAGE_STEPS: Array<Exclude<IpoTxStage, "Idle" | "Error">> = [
  "Preparing",
  "Signing",
  "Submitting",
  "Confirmed",
];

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
  const [txExplorerUrl, setTxExplorerUrl] = useState<string | null>(null);
  const [position, setPosition] = useState<ShareholderPositionView | null>(null);

  const busy =
    stage === "Preparing" || stage === "Signing" || stage === "Submitting";
  const totalCostStroops =
    BigInt(Math.max(0, Math.floor(numShares || 0))) * BigInt(sharePriceStroops);

  const refreshShareholderState = useCallback(async (addr: string | null) => {
    if (!addr) {
      setPosition(null);
      return;
    }
    try {
      const res = await fetch(
        `/api/treasury?shareholder=${encodeURIComponent(addr)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { shareholder?: ShareholderPositionView };
      if (data.shareholder) setPosition(data.shareholder);
    } catch {
      // ignore transient refresh failure
    }
  }, []);

  function handleWalletChange(addr: string | null) {
    setWallet(addr);
    void refreshShareholderState(addr);
  }

  async function executeIpoFlow(
    preparePayload:
      | { action: "prepare_buy_shares"; buyer: string; numShares: number }
      | { action: "prepare_claim_dividend"; shareholder: string },
    signer: string,
    label: string,
  ) {
    setStage("Preparing");
    setStatus(`Preparing: assembling ${label} Soroban transaction…`);
    setTxHash(null);
    setTxExplorerUrl(null);

    try {
      const prepRes = await fetch("/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(preparePayload),
      });
      const prepJson = (await prepRes.json()) as {
        ok?: boolean;
        unsignedXdr?: string;
        error?: string;
      };
      if (!prepRes.ok || !prepJson.ok || !prepJson.unsignedXdr) {
        throw new Error(prepJson.error ?? `Failed to prepare ${label} XDR.`);
      }

      setStage("Signing");
      setStatus(`Signing: awaiting Freighter approval for ${label}…`);
      const cfg = getStellarConfig();
      const signedXdr = await signTransactionWithFreighter(
        prepJson.unsignedXdr,
        cfg.networkPassphrase,
        signer,
      );

      setStage("Submitting");
      setStatus(`Submitting: broadcasting ${label} & polling Soroban RPC…`);
      const submitRes = await fetch("/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "submit_xdr", signedXdr }),
      });
      const submitJson = (await submitRes.json()) as {
        ok?: boolean;
        hash?: string;
        status?: "confirmed" | "pending";
        explorerUrl?: string;
        error?: string;
      };
      if (!submitRes.ok || !submitJson.ok || !submitJson.hash) {
        throw new Error(submitJson.error ?? `Soroban submission failed for ${label}.`);
      }

      setTxHash(submitJson.hash);
      setTxExplorerUrl(
        submitJson.explorerUrl ?? stellarExpertTxUrl(submitJson.hash),
      );
      setStage("Confirmed");
      setStatus(
        submitJson.status === "confirmed"
          ? `Confirmed: ${label} settled on Stellar Soroban.`
          : `Confirmed broadcast: ${label} submitted (awaiting ledger finality).`,
      );
      await refreshShareholderState(signer);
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
    await executeIpoFlow(
      { action: "prepare_buy_shares", buyer: wallet, numShares },
      wallet,
      `buy_shares(${numShares})`,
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
    await executeIpoFlow(
      { action: "prepare_claim_dividend", shareholder: wallet },
      wallet,
      "claim_dividend()",
    );
  }

  return (
    <div className="space-y-6">
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <div className="tag">Freighter Wallet</div>
            <h2 className="display text-2xl mt-0.5">Shareholder Actions</h2>
          </div>
          <WalletBar
            onConnect={handleWalletChange}
            onNetworkMismatch={setNetworkMismatch}
          />
        </div>

        {position && (
          <div className="mb-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="card-flat">
              <div className="text-(--color-muted)">Your Shares</div>
              <div className="text-lg font-medium mt-0.5">
                {position.shares.toLocaleString()}
              </div>
            </div>
            <div className="card-flat">
              <div className="text-(--color-muted)">Claimable Dividends</div>
              <div className="text-lg font-medium text-(--color-accent) mt-0.5">
                ${formatStroops(position.claimableDividendsStroops)} {quoteAssetCode}
              </div>
            </div>
            <div className="card-flat">
              <div className="text-(--color-muted)">Claimed Lifetime</div>
              <div className="text-lg font-medium mt-0.5">
                ${formatStroops(position.claimedDividendsStroops)} {quoteAssetCode}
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
          <div className="mt-5 pt-4 border-t border-(--color-rule) text-xs space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {STAGE_STEPS.map((step, idx) => {
                const currentIdx = STAGE_STEPS.indexOf(
                  stage === "Error" ? "Submitting" : stage,
                );
                const active = stage === step;
                const done = stage === "Confirmed" || (stage !== "Error" && currentIdx > idx);
                return (
                  <span key={step} className="flex items-center gap-2">
                    <span
                      className={
                        active
                          ? "text-(--color-accent) font-medium"
                          : done
                            ? "text-(--color-fg)"
                            : "text-(--color-muted)"
                      }
                    >
                      {step}
                    </span>
                    {idx < STAGE_STEPS.length - 1 && (
                      <span className="text-(--color-muted)">→</span>
                    )}
                  </span>
                );
              })}
              {stage === "Error" && (
                <span className="text-(--color-danger) font-medium">/ Error</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {status && <span className="text-(--color-fg)">{status}</span>}
              {txHash && (
                <a
                  href={txExplorerUrl ?? stellarExpertTxUrl(txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="link"
                >
                  view on stellar.expert →
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
