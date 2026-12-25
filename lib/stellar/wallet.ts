import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { getStellarConfig, type StellarNetworkName } from "./config";

export interface FreighterNetworkDetails {
  network?: string;
  networkPassphrase?: string;
  error?: string;
}

export interface FreighterApi {
  isConnected: () => Promise<boolean>;
  requestAccess: () => Promise<{ address?: string; error?: string } | string>;
  getPublicKey?: () => Promise<string>;
  getNetworkDetails?: () => Promise<FreighterNetworkDetails>;
  getNetwork?: () => Promise<{ network?: string; networkPassphrase?: string; error?: string } | string>;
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

export interface FreighterNetworkMismatch {
  mismatch: boolean;
  freighterNetwork: StellarNetworkName | string | null;
  expectedNetwork: StellarNetworkName;
  message: string | null;
}

export function normalizeFreighterNetwork(
  rawNetwork?: string | null,
  rawPassphrase?: string | null,
): StellarNetworkName | string | null {
  const pass = (rawPassphrase ?? "").trim();
  if (pass.includes("Test SDF Network")) return "testnet";
  if (pass.includes("Public Global Stellar Network")) return "mainnet";
  if (pass.includes("Test SDF Future Network")) return "futurenet";

  const net = (rawNetwork ?? "").trim().toLowerCase();
  if (!net) return null;
  if (net === "testnet") return "testnet";
  if (net === "public" || net === "mainnet") return "mainnet";
  if (net === "futurenet") return "futurenet";
  return net;
}

export function detectFreighterNetworkMismatch(
  details: FreighterNetworkDetails | null | undefined,
  cfg = getStellarConfig(),
): FreighterNetworkMismatch {
  if (!details) {
    return {
      mismatch: false,
      freighterNetwork: null,
      expectedNetwork: cfg.network,
      message: null,
    };
  }
  const detected = normalizeFreighterNetwork(details.network, details.networkPassphrase);
  if (!detected) {
    return {
      mismatch: false,
      freighterNetwork: null,
      expectedNetwork: cfg.network,
      message: null,
    };
  }
  const passMismatch =
    Boolean(details.networkPassphrase?.trim()) &&
    details.networkPassphrase!.trim() !== cfg.networkPassphrase;
  const mismatch = detected !== cfg.network || passMismatch;

  return {
    mismatch,
    freighterNetwork: detected,
    expectedNetwork: cfg.network,
    message: mismatch
      ? `Network mismatch: Freighter is set to ${detected.toUpperCase()}, expected ${cfg.network.toUpperCase()} (NEXT_PUBLIC_STELLAR_NETWORK=${cfg.network}).`
      : null,
  };
}

export async function getFreighterNetwork(): Promise<FreighterNetworkDetails | null> {
  if (!isFreighterAvailable() || !window.freighterApi) return null;
  if (typeof window.freighterApi.getNetworkDetails === "function") {
    const res = await window.freighterApi.getNetworkDetails();
    if (res && !res.error) return res;
  }
  if (typeof window.freighterApi.getNetwork === "function") {
    const res = await window.freighterApi.getNetwork();
    if (typeof res === "string") return { network: res };
    if (res && !res.error) return res;
  }
  return null;
}
