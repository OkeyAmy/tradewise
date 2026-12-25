"use client";

import { useState } from "react";
import {
  getStellarConfig,
  shortenStellarKey,
  stellarExpertAccountUrl,
} from "@/lib/stellar/config";
import {
  connectFreighter,
  detectFreighterNetworkMismatch,
  getFreighterNetwork,
} from "@/lib/stellar/wallet";

export default function WalletBar({
  onConnect,
  onNetworkMismatch,
}: {
  onConnect?: (publicKey: string | null) => void;
  onNetworkMismatch?: (mismatch: boolean) => void;
}) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [mismatchInfo, setMismatchInfo] = useState<{
    walletNetwork: string | null;
    expectedNetwork: string;
  } | null>(null);

  async function refreshFreighterNetwork() {
    const cfg = getStellarConfig();
    const netInfo = await getFreighterNetwork();
    const check = detectFreighterNetworkMismatch(netInfo, cfg);
    if (check.mismatch) {
      setMismatchInfo({
        walletNetwork: check.walletNetwork,
        expectedNetwork: check.expectedNetwork,
      });
      onNetworkMismatch?.(true);
    } else {
      setMismatchInfo(null);
      onNetworkMismatch?.(false);
    }
  }

  async function handleConnect() {
    setError(null);
    setConnecting(true);
    try {
      const addr = await connectFreighter();
      setPublicKey(addr);
      onConnect?.(addr);
      await refreshFreighterNetwork();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect Freighter");
    } finally {
      setConnecting(false);
    }
  }

  function handleDisconnect() {
    setPublicKey(null);
    setError(null);
    setMismatchInfo(null);
    onNetworkMismatch?.(false);
    onConnect?.(null);
  }

  return (
    <div className="flex flex-col items-end gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        {publicKey ? (
          <>
            <span className="pill pill-live">
              <span className="dot dot-pulse" />
              freighter
            </span>
            <a
              href={stellarExpertAccountUrl(publicKey)}
              target="_blank"
              rel="noreferrer"
              className="link"
            >
              {shortenStellarKey(publicKey, 6)}
            </a>
            <button type="button" onClick={handleDisconnect} className="btn">
              disconnect
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting}
            className="btn btn-primary"
          >
            {connecting ? "connecting…" : "connect freighter"}
          </button>
        )}
        {error && <span className="text-(--color-amber)">{error}</span>}
      </div>
      {mismatchInfo && (
        <div
          role="alert"
          className="px-3 py-2 rounded border border-(--color-amber) text-(--color-amber) text-xs max-w-md"
        >
          Network mismatch: Freighter is connected to{" "}
          <strong>{(mismatchInfo.walletNetwork ?? "unknown").toUpperCase()}</strong>,
          but TradeWise expects{" "}
          <strong>{mismatchInfo.expectedNetwork.toUpperCase()}</strong>{" "}
          (NEXT_PUBLIC_STELLAR_NETWORK). Switch Freighter network before signing.
        </div>
      )}
    </div>
  );
}
