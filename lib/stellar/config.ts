import { Asset, Networks } from "@stellar/stellar-sdk";

export type StellarNetworkName = "testnet" | "mainnet" | "futurenet";

export const STROOPS_PER_UNIT = 10_000_000n;
export const STELLAR_DECIMALS = 7;

export interface StellarNetworkConfig {
  network: StellarNetworkName;
  networkPassphrase: string;
  horizonUrl: string;
  sorobanRpcUrl: string;
  expertBaseUrl: string;
  quoteAssetCode: string;
  quoteAssetIssuer: string;
  treasuryContractId: string | null;
}

const NETWORK_DEFAULTS: Record<
  StellarNetworkName,
  {
    passphrase: string;
    horizonUrl: string;
    sorobanRpcUrl: string;
    expertSegment: string;
    usdcIssuer: string;
  }
> = {
  testnet: {
    passphrase: Networks.TESTNET,
    horizonUrl: "https://horizon-testnet.stellar.org",
    sorobanRpcUrl: "https://soroban-testnet.stellar.org",
    expertSegment: "testnet",
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  },
  mainnet: {
    passphrase: Networks.PUBLIC,
    horizonUrl: "https://horizon.stellar.org",
    sorobanRpcUrl: "https://mainnet.sorobanrpc.com",
    expertSegment: "public",
    usdcIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  },
  futurenet: {
    passphrase: Networks.FUTURENET,
    horizonUrl: "https://horizon-futurenet.stellar.org",
    sorobanRpcUrl: "https://rpc-futurenet.stellar.org",
    expertSegment: "testnet",
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  },
};

export function getStellarConfig(): StellarNetworkConfig {
  const rawNet = (process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet").toLowerCase();
  const network: StellarNetworkName =
    rawNet === "mainnet" || rawNet === "futurenet" ? rawNet : "testnet";
  const defaults = NETWORK_DEFAULTS[network];

  const contractId = process.env.NEXT_PUBLIC_TREASURY_CONTRACT_ID?.trim() || null;

  return {
    network,
    networkPassphrase: defaults.passphrase,
    horizonUrl: process.env.NEXT_PUBLIC_HORIZON_URL?.trim() || defaults.horizonUrl,
    sorobanRpcUrl:
      process.env.NEXT_PUBLIC_SOROBAN_RPC_URL?.trim() || defaults.sorobanRpcUrl,
    expertBaseUrl: `https://stellar.expert/explorer/${defaults.expertSegment}`,
    quoteAssetCode: process.env.NEXT_PUBLIC_QUOTE_ASSET_CODE?.trim() || "USDC",
    quoteAssetIssuer:
      process.env.NEXT_PUBLIC_QUOTE_ASSET_ISSUER?.trim() || defaults.usdcIssuer,
    treasuryContractId: contractId,
  };
}

export function getQuoteAsset(cfg = getStellarConfig()): Asset {
  if (cfg.quoteAssetCode === "XLM" || !cfg.quoteAssetIssuer) {
    return Asset.native();
  }
  return new Asset(cfg.quoteAssetCode, cfg.quoteAssetIssuer);
}

/**
 * Format 7-decimal Stellar stroops into a human-readable decimal string.
 */
export function formatStroops(
  stroops: bigint | number | string,
  maxFractionDigits = 2,
): string {
  const value = typeof stroops === "bigint" ? stroops : BigInt(stroops);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / STROOPS_PER_UNIT;
  const frac = abs % STROOPS_PER_UNIT;

  const wholeStr = whole.toLocaleString("en-US");
  if (maxFractionDigits <= 0) {
    return `${negative ? "-" : ""}${wholeStr}`;
  }

  const fracPadded = frac.toString().padStart(STELLAR_DECIMALS, "0");
  const sliced = fracPadded.slice(0, Math.min(maxFractionDigits, STELLAR_DECIMALS));
  return `${negative ? "-" : ""}${wholeStr}.${sliced}`;
}

/**
 * Parse a decimal amount string (e.g. "12.50") into 7-decimal Stellar stroops.
 */
export function parseStroops(amount: string): bigint {
  const trimmed = amount.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid Stellar decimal amount: "${amount}"`);
  }
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  if (fracPart.length > STELLAR_DECIMALS) {
    throw new Error(`Amount exceeds ${STELLAR_DECIMALS} Stellar decimal places`);
  }
  const paddedFrac = fracPart.padEnd(STELLAR_DECIMALS, "0");
  const combined = BigInt(wholePart) * STROOPS_PER_UNIT + BigInt(paddedFrac || "0");
  return negative ? -combined : combined;
}

export function stellarExpertTxUrl(txHash: string, cfg = getStellarConfig()): string {
  return `${cfg.expertBaseUrl}/tx/${txHash}`;
}

export function stellarExpertAccountUrl(
  address: string,
  cfg = getStellarConfig(),
): string {
  return `${cfg.expertBaseUrl}/account/${address}`;
}

export function stellarExpertContractUrl(
  contractId: string,
  cfg = getStellarConfig(),
): string {
  return `${cfg.expertBaseUrl}/contract/${contractId}`;
}

export function shortenStellarKey(key: string, chars = 5): string {
  if (key.length <= chars * 2 + 3) return key;
  return `${key.slice(0, chars)}…${key.slice(-chars)}`;
}
