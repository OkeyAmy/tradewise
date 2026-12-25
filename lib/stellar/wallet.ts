import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { getStellarConfig, type StellarNetworkName } from "./config";

export interface FreighterNetworkInfo {
  network?: string;
  networkPassphrase?: string;
  error?: string;
}

export interface FreighterApi {
  isConnected: () => Promise<boolean>;
  requestAccess: () => Promise<{ address?: string; error?: string } | string>;
  getPublicKey?: () => Promise<string>;
  getNetworkDetails?: () => Promise<FreighterNetworkInfo>;
  getNetwork?: () => Promise<FreighterNetworkInfo | string>;
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; accountToSign?: string },
  ) => Promise<{ signedTxXdr?: string; error?: string } | string>;
}

declare global {
  interface Window {
    freighterApi?: FreighterApi;
  }
}

export function isValidStellarPublicKey(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address);
}

export function isValidSorobanContractId(contractId: string): boolean {
  return StrKey.isValidContract(contractId);
}

export function generateStellarKeypair(): { publicKey: string; secret: string } {
  const kp = Keypair.random();
  return {
    publicKey: kp.publicKey(),
    secret: kp.secret(),
  };
}

export function isFreighterAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.freighterApi !== "undefined";
}

export async function connectFreighter(): Promise<string> {
  if (!isFreighterAvailable() || !window.freighterApi) {
    throw new Error(
      "Freighter wallet not detected. Install Freighter (https://freighter.app) to sign Stellar transactions.",
    );
  }

  const res = await window.freighterApi.requestAccess();
  const address = typeof res === "string" ? res : res.address;
  if (!address || !isValidStellarPublicKey(address)) {
    const errMsg = typeof res === "object" && res?.error ? res.error : "Access denied";
    throw new Error(`Freighter connection failed: ${errMsg}`);
  }
  return address;
}

export async function signTransactionWithFreighter(
  xdr: string,
  networkPassphrase: string,
  accountToSign?: string,
): Promise<string> {
  if (!isFreighterAvailable() || !window.freighterApi) {
    throw new Error("Freighter wallet not detected.");
  }

  const res = await window.freighterApi.signTransaction(xdr, {
    networkPassphrase,
    accountToSign,
  });

  if (typeof res === "string") {
    return res;
  }
  if (res.signedTxXdr) {
    return res.signedTxXdr;
  }
  throw new Error(res.error ?? "Freighter failed to sign transaction XDR.");
}

export function normalizeFreighterNetwork(
  raw: string | null | undefined,
): StellarNetworkName | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed === Networks.PUBLIC) return "mainnet";
  if (trimmed === Networks.TESTNET) return "testnet";
  if (trimmed === Networks.FUTURENET) return "futurenet";
  const lower = trimmed.toLowerCase();
  if (lower === "public" || lower === "mainnet") return "mainnet";
  if (lower === "testnet") return "testnet";
  if (lower === "futurenet") return "futurenet";
  return null;
}

export function detectFreighterNetworkMismatch(
  info: FreighterNetworkInfo | string | null | undefined,
  cfg = getStellarConfig(),
): {
  mismatch: boolean;
  walletNetwork: string | null;
  expectedNetwork: StellarNetworkName;
} {
  if (!info) {
    return { mismatch: false, walletNetwork: null, expectedNetwork: cfg.network };
  }
  const rawNet = typeof info === "string" ? info : info.network;
  const rawPassphrase =
    typeof info === "string" ? undefined : info.networkPassphrase;
  const normalized =
    normalizeFreighterNetwork(rawPassphrase) ??
    normalizeFreighterNetwork(rawNet);
  const walletNetwork = normalized ?? (rawNet?.trim().toLowerCase() || null);

  if (!walletNetwork && !rawPassphrase) {
    return { mismatch: false, walletNetwork: null, expectedNetwork: cfg.network };
  }

  const passphraseMismatch = Boolean(
    rawPassphrase && rawPassphrase.trim() !== cfg.networkPassphrase,
  );
  const nameMismatch = Boolean(normalized && normalized !== cfg.network);
  const unknownMismatch = Boolean(
    !normalized && !rawPassphrase && walletNetwork && walletNetwork !== cfg.network,
  );

  return {
    mismatch: passphraseMismatch || nameMismatch || unknownMismatch,
    walletNetwork: walletNetwork ?? rawPassphrase?.trim() ?? null,
    expectedNetwork: cfg.network,
  };
}

export async function getFreighterNetwork(): Promise<FreighterNetworkInfo | null> {
  if (!isFreighterAvailable() || !window.freighterApi) return null;
  try {
    if (window.freighterApi.getNetworkDetails) {
      const details = await window.freighterApi.getNetworkDetails();
      if (details && !details.error) return details;
    }
    if (window.freighterApi.getNetwork) {
      const net = await window.freighterApi.getNetwork();
      return typeof net === "string" ? { network: net } : net;
    }
  } catch {
    return null;
  }
  return null;
}
