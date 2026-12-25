import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BASE_FEE,
  Account,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  detectFreighterNetworkMismatch,
  generateStellarKeypair,
  normalizeFreighterNetwork,
} from "../lib/stellar/wallet";
import { submitSignedSorobanXdr } from "../lib/stellar/treasury";
import { GET, POST } from "../app/api/treasury/route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function buildSignedDummyTxXdr(): { publicKey: string; signedXdr: string } {
  const kp = generateStellarKeypair();
  const account = new Account(kp.publicKey, "100");
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: "101" }))
    .setTimeout(30)
    .build();
  return { publicKey: kp.publicKey, signedXdr: tx.toXDR() };
}

describe("Freighter network mismatch detection", () => {
  it("normalizes Stellar passphrases and network names", () => {
    expect(normalizeFreighterNetwork("TESTNET")).toBe("testnet");
    expect(normalizeFreighterNetwork("PUBLIC")).toBe("mainnet");
    expect(normalizeFreighterNetwork(Networks.PUBLIC)).toBe("mainnet");
    expect(normalizeFreighterNetwork(Networks.TESTNET)).toBe("testnet");
    expect(normalizeFreighterNetwork(Networks.FUTURENET)).toBe("futurenet");
  });

  it("detects mismatch when Freighter network differs from NEXT_PUBLIC_STELLAR_NETWORK", () => {
    vi.stubEnv("NEXT_PUBLIC_STELLAR_NETWORK", "testnet");
    const mismatch = detectFreighterNetworkMismatch({
      network: "PUBLIC",
      networkPassphrase: Networks.PUBLIC,
    });
    expect(mismatch).toEqual({
      mismatch: true,
      walletNetwork: "mainnet",
      expectedNetwork: "testnet",
    });

    const match = detectFreighterNetworkMismatch({
      network: "TESTNET",
      networkPassphrase: Networks.TESTNET,
    });
    expect(match.mismatch).toBe(false);
  });
});

describe("Soroban submitSignedSorobanXdr & /api/treasury actions", () => {
  it("polls getTransaction until SUCCESS and returns confirmed status", async () => {
    const { signedXdr } = buildSignedDummyTxXdr();
    let polls = 0;
    const fakeServer = {
      sendTransaction: vi.fn(async () => ({
        status: "PENDING",
        hash: "ab12cd34ef56",
      })),
      getTransaction: vi.fn(async () => {
        polls += 1;
        if (polls < 2) {
          return { status: rpc.Api.GetTransactionStatus.NOT_FOUND };
        }
        return {
          status: rpc.Api.GetTransactionStatus.SUCCESS,
          ledger: 912345,
        };
      }),
    };

    const res = await submitSignedSorobanXdr(signedXdr, {
      maxAttempts: 4,
      pollIntervalMs: 0,
      server: fakeServer as never,
    });
    expect(res).toEqual({
      hash: "ab12cd34ef56",
      status: "confirmed",
      ledger: 912345,
    });
    expect(fakeServer.getTransaction).toHaveBeenCalledTimes(2);
  });

  it("handles POST /api/treasury validation and GET shareholder lookup", async () => {
    const { publicKey } = buildSignedDummyTxXdr();

    const getRes = await GET(
      new Request(`http://localhost/api/treasury?shareholder=${publicKey}`),
    );
    const getJson = (await getRes.json()) as {
      shareholder?: { address: string; shares: number };
    };
    expect(getRes.status).toBe(200);
    expect(getJson.shareholder?.address).toBe(publicKey);

    const badBuyer = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_buy_shares",
          buyer: "invalid-key",
          numShares: 5,
        }),
      }),
    );
    expect(badBuyer.status).toBe(400);

    const unsetContract = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_claim_dividend",
          shareholder: publicKey,
        }),
      }),
    );
    expect(unsetContract.status).toBe(400);
    const unsetJson = (await unsetContract.json()) as { error?: string };
    expect(unsetJson.error).toContain("NEXT_PUBLIC_TREASURY_CONTRACT_ID");
  });

  it("submits signed XDR through POST /api/treasury submit_xdr and returns explorerUrl", async () => {
    const { signedXdr } = buildSignedDummyTxXdr();
    vi.spyOn(rpc.Server.prototype, "sendTransaction").mockResolvedValue({
      status: "PENDING",
      hash: "deadbeef12345678",
    } as never);
    vi.spyOn(rpc.Server.prototype, "getTransaction").mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.SUCCESS,
      ledger: 777001,
    } as never);

    const res = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "submit_xdr",
          signedXdr,
        }),
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      action: string;
      hash: string;
      status: string;
      ledger: number;
      explorerUrl: string;
    };
    expect(json).toMatchObject({
      ok: true,
      action: "submit_xdr",
      hash: "deadbeef12345678",
      status: "confirmed",
      ledger: 777001,
    });
    expect(json.explorerUrl).toContain(
      "stellar.expert/explorer/testnet/tx/deadbeef12345678",
    );
  });

  it("prepares unsigned XDR for prepare_buy_shares and prepare_claim_dividend", async () => {
    const { publicKey } = buildSignedDummyTxXdr();
    vi.stubEnv(
      "NEXT_PUBLIC_TREASURY_CONTRACT_ID",
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    vi.spyOn(rpc.Server.prototype, "getAccount").mockResolvedValue(
      new Account(publicKey, "100"),
    );
    vi.spyOn(rpc.Server.prototype, "prepareTransaction").mockImplementation(
      async (tx) => tx as never,
    );

    const buyRes = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_buy_shares",
          buyer: publicKey,
          numShares: 12,
        }),
      }),
    );
    expect(buyRes.status).toBe(200);
    const buyJson = (await buyRes.json()) as {
      ok: boolean;
      action: string;
      unsignedXdr: string;
    };
    expect(buyJson.ok).toBe(true);
    expect(buyJson.action).toBe("prepare_buy_shares");
    expect(buyJson.unsignedXdr.length).toBeGreaterThan(20);

    const claimRes = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_claim_dividend",
          shareholder: publicKey,
        }),
      }),
    );
    expect(claimRes.status).toBe(200);
    const claimJson = (await claimRes.json()) as {
      ok: boolean;
      action: string;
      unsignedXdr: string;
    };
    expect(claimJson.ok).toBe(true);
    expect(claimJson.action).toBe("prepare_claim_dividend");
    expect(claimJson.unsignedXdr.length).toBeGreaterThan(20);
  });
});
