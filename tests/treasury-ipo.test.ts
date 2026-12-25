import { describe, expect, it, vi, afterEach } from "vitest";
import {
  Account,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import { getStellarConfig } from "../lib/stellar/config";
import * as treasury from "../lib/stellar/treasury";

vi.mock("../lib/stellar/treasury", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/stellar/treasury")>();
  return {
    ...actual,
    buildBuySharesTxXdr: vi.fn(actual.buildBuySharesTxXdr),
    buildClaimDividendTxXdr: vi.fn(actual.buildClaimDividendTxXdr),
    submitSignedSorobanXdr: vi.fn(actual.submitSignedSorobanXdr),
    getShareholderPosition: vi.fn(actual.getShareholderPosition),
  };
});
import {
  detectFreighterNetworkMismatch,
  normalizeFreighterNetwork,
} from "../lib/stellar/wallet";
import { GET, POST } from "../app/api/treasury/route";

function makeSignedTestnetXdr(): { signedXdr: string; publicKey: string } {
  const kp = Keypair.random();
  const account = new Account(kp.publicKey(), "100");
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: "102" }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  return { signedXdr: tx.toXDR(), publicKey: kp.publicKey() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Freighter network mismatch detection", () => {
  it("normalizes Freighter network labels and passphrases", () => {
    expect(normalizeFreighterNetwork("TESTNET")).toBe("testnet");
    expect(normalizeFreighterNetwork("PUBLIC")).toBe("mainnet");
    expect(normalizeFreighterNetwork(null, Networks.PUBLIC)).toBe("mainnet");
    expect(normalizeFreighterNetwork("FUTURENET")).toBe("futurenet");
  });

  it("flags mismatch when Freighter differs from NEXT_PUBLIC_STELLAR_NETWORK", () => {
    const testnetCfg = { ...getStellarConfig(), network: "testnet" as const, networkPassphrase: Networks.TESTNET };
    const matched = detectFreighterNetworkMismatch(
      { network: "TESTNET", networkPassphrase: Networks.TESTNET },
      testnetCfg,
    );
    expect(matched.mismatch).toBe(false);
    expect(matched.message).toBeNull();

    const mismatched = detectFreighterNetworkMismatch(
      { network: "PUBLIC", networkPassphrase: Networks.PUBLIC },
      testnetCfg,
    );
    expect(mismatched.mismatch).toBe(true);
    expect(mismatched.freighterNetwork).toBe("mainnet");
    expect(mismatched.message).toContain("MAINNET");
    expect(mismatched.message).toContain("TESTNET");
  });
});

describe("submitSignedSorobanXdr & confirmation polling", () => {
  it("submits signed XDR, polls NOT_FOUND -> SUCCESS, and returns explorer URL", async () => {
    const { signedXdr } = makeSignedTestnetXdr();
    const txHash = "a1".repeat(32);
    let pollCount = 0;

    const fakeServer = {
      sendTransaction: vi.fn().mockResolvedValue({
        status: "PENDING",
        hash: txHash,
      }),
      getTransaction: vi.fn().mockImplementation(async () => {
        pollCount += 1;
        if (pollCount < 3) {
          return { status: rpc.Api.GetTransactionStatus.NOT_FOUND };
        }
        return {
          status: rpc.Api.GetTransactionStatus.SUCCESS,
          ledger: 88421,
          returnValue: nativeToScVal(250_000_000n, { type: "i128" }),
        };
      }),
    };

    const res = await treasury.submitSignedSorobanXdr(signedXdr, {
      server: fakeServer as unknown as rpc.Server,
      maxPollAttempts: 5,
      pollIntervalMs: 1,
      networkPassphrase: Networks.TESTNET,
    });

    expect(res.status).toBe("CONFIRMED");
    expect(res.txHash).toBe(txHash);
    expect(res.ledger).toBe(88421);
    expect(res.returnValue).toBe("250000000");
    expect(res.explorerUrl).toContain(`/tx/${txHash}`);
    expect(pollCount).toBe(3);
  });

  it("throws when Soroban RPC reports FAILED on-chain", async () => {
    const { signedXdr } = makeSignedTestnetXdr();
    const fakeServer = {
      sendTransaction: vi.fn().mockResolvedValue({
        status: "PENDING",
        hash: "b2".repeat(32),
      }),
      getTransaction: vi.fn().mockResolvedValue({
        status: rpc.Api.GetTransactionStatus.FAILED,
      }),
    };

    await expect(
      treasury.submitSignedSorobanXdr(signedXdr, {
        server: fakeServer as unknown as rpc.Server,
        maxPollAttempts: 3,
        pollIntervalMs: 1,
        networkPassphrase: Networks.TESTNET,
      }),
    ).rejects.toThrow(/failed on-chain/i);
  });
});

describe("POST /api/treasury & GET /api/treasury route actions", () => {
  it("handles prepare_buy_shares, prepare_claim_dividend, and submit_xdr actions", async () => {
    const { signedXdr, publicKey } = makeSignedTestnetXdr();

    vi.mocked(treasury.buildBuySharesTxXdr).mockResolvedValue("UNSIGNED_BUY_XDR");
    vi.mocked(treasury.buildClaimDividendTxXdr).mockResolvedValue("UNSIGNED_CLAIM_XDR");
    vi.mocked(treasury.submitSignedSorobanXdr).mockResolvedValue({
      txHash: "c3".repeat(32),
      status: "CONFIRMED",
      ledger: 90123,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"c3".repeat(32)}`,
    });
    vi.mocked(treasury.getShareholderPosition).mockResolvedValue({
      address: publicKey,
      shares: 25,
      claimableDividendsStroops: "0",
      claimedDividendsStroops: "125000000",
    });

    const prepBuyRes = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_buy_shares",
          buyer: publicKey,
          numShares: 25,
        }),
      }),
    );
    expect(prepBuyRes.status).toBe(200);
    expect(await prepBuyRes.json()).toMatchObject({
      action: "prepare_buy_shares",
      unsignedXdr: "UNSIGNED_BUY_XDR",
    });

    const prepClaimRes = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "prepare_claim_dividend",
          shareholder: publicKey,
        }),
      }),
    );
    expect(prepClaimRes.status).toBe(200);
    expect(await prepClaimRes.json()).toMatchObject({
      action: "prepare_claim_dividend",
      unsignedXdr: "UNSIGNED_CLAIM_XDR",
    });

    const subRes = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "submit_xdr",
          signedXdr,
          shareholder: publicKey,
        }),
      }),
    );
    expect(subRes.status).toBe(200);
    const subJson = await subRes.json();
    expect(subJson.status).toBe("CONFIRMED");
    expect(subJson.txHash).toBe("c3".repeat(32));

    const getRes = await GET(
      new Request(`http://localhost/api/treasury?shareholder=${publicKey}`),
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.shareholder).toBeDefined();

    const invalidRes = await POST(
      new Request("http://localhost/api/treasury", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "prepare_buy_shares", buyer: "bad_key", numShares: 0 }),
      }),
    );
    expect(invalidRes.status).toBe(400);
  });
});
