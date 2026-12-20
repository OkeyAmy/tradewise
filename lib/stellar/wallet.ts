import { Keypair, StrKey } from "@stellar/stellar-sdk";

export interface FreighterApi {
  isConnected: () => Promise<boolean>;
  requestAccess: () => Promise<{ address?: string; error?: string } | string>;
  getPublicKey?: () => Promise<string>;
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
