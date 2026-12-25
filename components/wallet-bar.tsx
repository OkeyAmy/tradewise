"use client";

import { useCallback, useState } from "react";
import {
  getStellarConfig,
  shortenStellarKey,
  stellarExpertAccountUrl,
} from "@/lib/stellar/config";
import {
  connectFreighter,
  detectFreighterNetworkMismatch,
  getFreighterNetwork,
  type FreighterNetworkMismatch,
} from "@/lib/stellar/wallet";

export default function WalletBar({
  onConnect,
  onNetworkMismatchChange,
}: {
  onConnect?: (publicKey: string | null) => void;
  onNetworkMismatchChange?: (mismatch: boolean) => void;
}) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [networkState, setNetworkState] =
    useState<FreighterNetworkMismatch | null>(null);

  const checkNetwork = useCallback(async () => {
    try {
      const details = await getFreighterNetwork();
      const evaluation = detectFreighterNetworkMismatch(
        details,
        getStellarConfig(),
      );
      setNetworkState(evaluation);
      onNetworkMismatchChange?.(evaluation.mismatch);
    } catch {
      setNetworkState(null);
      onNetworkMismatchChange?.(false);
    }
  }, [onNetworkMismatchChange]);

  async function handleConnect() {
    setError(null);
    setConnecting(true);
    try {
      const addr = await connectFreighter();
      setPublicKey(addr);
      onConnect?.(addr);
      await checkNetwork();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to connect Freighter",
      );
    } finally {
      setConnecting(false);
    }
  }

  function handleDisconnect() {
    setPublicKey(null);
    setError(null);
    setNetworkState(null);
    onNetworkMismatchChange?.(false);
    onConnect?.(null);
  }

  return (
    <div className="space-y-2 text-xs">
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

      {networkState?.mismatch && networkState.message && (
        <div
          role="alert"
          data-testid="freighter-network-mismatch"
          className="px-3 py-2 border border-(--color-amber) text-(--color-amber) flex flex-wrap items-center justify-between gap-3"
        >
          <span>{networkState.message}</span>
          <button
            type="button"
            onClick={() => void checkNetwork()}
            className="link"
          >
            recheck network
          </button>
        </div>
      )}
    </div>
  );
}
