"use client";

import { useState } from "react";
import { rpc, TransactionBuilder } from "@stellar/stellar-sdk";
import WalletBar from "@/components/wallet-bar";
import {
  formatStroops,
  getStellarConfig,
  stellarExpertTxUrl,
} from "@/lib/stellar/config";
import {
  buildBuySharesTxXdr,
  buildClaimDividendTxXdr,
} from "@/lib/stellar/treasury";
import { signTransactionWithFreighter } from "@/lib/stellar/wallet";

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
  const [wallet, setWallet] = useState<string | null>(null);
  const [numShares, setNumShares] = useState<number>(10);
  const [status, setStatus] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const totalCostStroops =
    BigInt(Math.max(0, Math.floor(numShares || 0))) * BigInt(sharePriceStroops);

  async function submitSignedXdr(unsignedXdr: string, signer: string) {
    const cfg = getStellarConfig();
    const signedXdr = await signTransactionWithFreighter(
      unsignedXdr,
      cfg.networkPassphrase,
      signer,
    );
    const server = new rpc.Server(cfg.sorobanRpcUrl);
    const parsedTx = TransactionBuilder.fromXDR(signedXdr, cfg.networkPassphrase);
    const sent = await server.sendTransaction(parsedTx);
    if (sent.status === "ERROR") {
      throw new Error(`Soroban RPC rejected transaction: ${sent.status}`);
    }
    return sent.hash;
  }

  async function handleBuyShares() {
    if (!wallet) {
      setStatus("Connect Freighter first to purchase shares.");
      return;
    }
    if (!contractConfigured) {
      setStatus(
        "Set NEXT_PUBLIC_TREASURY_CONTRACT_ID in .env.local to submit live Soroban transactions.",
      );
      return;
    }

    setBusy(true);
    setStatus("Building Soroban buy_shares transaction…");
    setTxHash(null);
    try {
      const xdr = await buildBuySharesTxXdr(wallet, numShares);
      setStatus("Awaiting Freighter signature…");
      const hash = await submitSignedXdr(xdr, wallet);
      setTxHash(hash);
      setStatus(`Submitted buy_shares(${numShares}) to Stellar.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Transaction failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClaimDividend() {
    if (!wallet) {
      setStatus("Connect Freighter first to claim dividends.");
      return;
    }
    if (!contractConfigured) {
      setStatus(
        "Set NEXT_PUBLIC_TREASURY_CONTRACT_ID in .env.local to claim live Soroban dividends.",
      );
      return;
    }

    setBusy(true);
    setStatus("Building Soroban claim_dividend transaction…");
    setTxHash(null);
    try {
      const xdr = await buildClaimDividendTxXdr(wallet);
      setStatus("Awaiting Freighter signature…");
      const hash = await submitSignedXdr(xdr, wallet);
      setTxHash(hash);
      setStatus("Submitted claim_dividend() to Stellar.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Claim failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <div className="tag">Freighter Wallet</div>
            <h2 className="display text-2xl mt-0.5">Shareholder Actions</h2>
          </div>
          <WalletBar onConnect={setWallet} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Buy shares panel */}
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
              disabled={busy || killed || numShares <= 0}
              className="btn btn-primary"
            >
              {killed ? "sales halted (kill switch)" : `buy ${numShares} shares`}
            </button>
          </div>

          {/* Claim dividends panel */}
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
              disabled={busy}
              className="btn"
            >
              claim {quoteAssetCode} dividends
            </button>
          </div>
        </div>

        {status && (
          <div className="mt-5 pt-4 border-t border-(--color-rule) text-xs flex flex-wrap items-center gap-3">
            <span className="text-(--color-fg)">{status}</span>
            {txHash && (
              <a
                href={stellarExpertTxUrl(txHash)}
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
    </div>
  );
}
