"use client";

import { useState } from "react";
import { shortenStellarKey, stellarExpertAccountUrl } from "@/lib/stellar/config";
import { connectFreighter } from "@/lib/stellar/wallet";

export default function WalletBar({
  onConnect,
}: {
  onConnect?: (publicKey: string | null) => void;
}) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  async function handleConnect() {
    setError(null);
    setConnecting(true);
    try {
      const addr = await connectFreighter();
      setPublicKey(addr);
      onConnect?.(addr);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect Freighter");
    } finally {
      setConnecting(false);
    }
  }

  function handleDisconnect() {
    setPublicKey(null);
    setError(null);
    onConnect?.(null);
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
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
  );
}
