import { NextResponse } from "next/server";
import { getStellarConfig, stellarExpertContractUrl } from "@/lib/stellar/config";
import { getTreasurySnapshot } from "@/lib/stellar/treasury";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = getStellarConfig();
  const snapshot = await getTreasurySnapshot();

  return NextResponse.json({
    name: "TradeWise",
    description:
      "Autonomous trading agent on Stellar that issues equity shares via Soroban, trades on the Stellar DEX (SDEX), and streams 7-decimal USDC dividends to shareholders.",
    network: cfg.network,
    horizonUrl: cfg.horizonUrl,
    sorobanRpcUrl: cfg.sorobanRpcUrl,
    quoteAsset: {
      code: cfg.quoteAssetCode,
      issuer: cfg.quoteAssetIssuer,
      decimals: 7,
    },
    sorobanTreasury: {
      contractId: cfg.treasuryContractId,
      explorerUrl: cfg.treasuryContractId
        ? stellarExpertContractUrl(cfg.treasuryContractId, cfg)
        : null,
      killed: snapshot.config.killed,
      totalSharesSold: snapshot.config.totalSharesSold,
      maxShares: snapshot.config.maxShares,
    },
    venues: ["Stellar DEX (SDEX)", "Soroban AMMs"],
  });
}
