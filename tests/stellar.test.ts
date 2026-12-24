import { describe, expect, it } from "vitest";
import {
  formatStroops,
  getStellarConfig,
  parseStroops,
  shortenStellarKey,
  stellarExpertAccountUrl,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "../lib/stellar/config";
import { computeSpreadBps, quoteFromOrderbook } from "../lib/stellar/sdex";
import {
  computeTradeMemoHash,
  evaluateSdexTradeSignal,
  normalizeTradePairSymbol,
} from "../lib/stellar/treasury";
import {
  generateStellarKeypair,
  isValidStellarPublicKey,
} from "../lib/stellar/wallet";

describe("Stellar stroops & explorer helpers", () => {
  it("formats and parses 7-decimal Stellar stroops accurately", () => {
    expect(formatStroops(10_000_000n)).toBe("1.00");
    expect(formatStroops(123_456_789n, 4)).toBe("12.3456");
    expect(formatStroops(-25_500_000n, 2)).toBe("-2.55");
    expect(parseStroops("10")).toBe(100_000_000n);
    expect(parseStroops("0.1154")).toBe(1_154_000n);
    expect(parseStroops("-42.5")).toBe(-425_000_000n);
    expect(() => parseStroops("1.12345678")).toThrow();
  });

  it("builds valid Stellar Expert URLs for testnet", () => {
    const cfg = getStellarConfig();
    expect(stellarExpertTxUrl("abc123", cfg)).toContain(
      "https://stellar.expert/explorer/testnet/tx/abc123",
    );
    expect(stellarExpertContractUrl("C123", cfg)).toContain(
      "https://stellar.expert/explorer/testnet/contract/C123",
    );
    expect(stellarExpertAccountUrl("G123", cfg)).toContain(
      "https://stellar.expert/explorer/testnet/account/G123",
    );
    expect(shortenStellarKey("GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe(
      "GBBD4…LFLA5",
    );
  });

  it("generates and validates Ed25519 Stellar keypairs", () => {
    const kp = generateStellarKeypair();
    expect(kp.publicKey.startsWith("G")).toBe(true);
    expect(kp.secret.startsWith("S")).toBe(true);
    expect(isValidStellarPublicKey(kp.publicKey)).toBe(true);
    expect(isValidStellarPublicKey("0x1234")).toBe(false);
  });
});

describe("SDEX orderbook & quote math", () => {
  it("computes spread in bps and estimates buy/sell quotes", () => {
    const spread = computeSpreadBps(0.1148, 0.1152);
    expect(spread).toBeCloseTo(34.78, 2);

    const book = {
      pair: "XLM/USDC",
      baseCode: "XLM",
      quoteCode: "USDC",
      network: "testnet",
      source: "testnet-reference" as const,
      bestBid: 0.1148,
      bestAsk: 0.1152,
      midPrice: 0.115,
      spreadBps: spread,
      bids: [{ price: 0.1148, amount: 50000 }],
      asks: [{ price: 0.1152, amount: 50000 }],
      fetchedAt: "2026-01-01T00:00:00.000Z",
    };

    const buyQuote = quoteFromOrderbook(book, "buy", 115.2);
    expect(buyQuote.estimatedOutput).toBeCloseTo(1000, 4);
    expect(buyQuote.feeXlm).toBe(0.00001);

    const sellQuote = quoteFromOrderbook(book, "sell", 1000);
    expect(sellQuote.estimatedOutput).toBeCloseTo(114.8, 4);
  });
});


describe("Autonomous SDEX signal & canonical SHA-256 memo_hash", () => {
  const sampleBook = {
    pair: "XLM/USDC",
    baseCode: "XLM",
    quoteCode: "USDC",
    network: "testnet",
    source: "testnet-reference" as const,
    bestBid: 0.1148,
    bestAsk: 0.1152,
    midPrice: 0.115,
    spreadBps: computeSpreadBps(0.1148, 0.1152),
    bids: [
      { price: 0.1148, amount: 80000 },
      { price: 0.1145, amount: 50000 },
    ],
    asks: [{ price: 0.1152, amount: 40000 }],
    fetchedAt: "2026-06-15T12:00:00.000Z",
  };

  it("computes a deterministic 32-byte SHA-256 memo_hash from trade params and snapshot timestamp", () => {
    expect(normalizeTradePairSymbol("XLM/USDC")).toBe("XLM_USDC");

    const first = computeTradeMemoHash({
      pair: "XLM/USDC",
      side: "buy",
      sizeStroops: 10_000_000_000n,
      priceStroops: 1_152_000n,
      pnlStroops: -2_000_000n,
      snapshotFetchedAt: "2026-06-15T12:00:00.000Z",
    });
    const second = computeTradeMemoHash({
      pair: "XLM_USDC",
      side: "buy",
      sizeStroops: "10000000000",
      priceStroops: "1152000",
      pnlStroops: "-2000000",
      snapshotFetchedAt: "2026-06-15T12:00:00.000Z",
    });

    expect(first.bytes).toBeInstanceOf(Uint8Array);
    expect(first.bytes.length).toBe(32);
    expect(first.hex).toMatch(/^[0-9a-f]{64}$/);
    expect(first.hex).toBe(second.hex);

    const changedTimestamp = computeTradeMemoHash({
      pair: "XLM/USDC",
      side: "buy",
      sizeStroops: 10_000_000_000n,
      priceStroops: 1_152_000n,
      pnlStroops: -2_000_000n,
      snapshotFetchedAt: "2026-06-15T12:00:01.000Z",
    });
    expect(changedTimestamp.hex).not.toBe(first.hex);
    expect(() =>
      computeTradeMemoHash({
        pair: "XLM/USDC",
        side: "buy",
        sizeStroops: 0n,
        priceStroops: 1_152_000n,
        pnlStroops: 0n,
        snapshotFetchedAt: "2026-06-15T12:00:00.000Z",
      }),
    ).toThrow();
  });

  it("evaluates SDEX spreads, orderbook depth bias, and spread threshold gating", () => {
    const readySignal = evaluateSdexTradeSignal(sampleBook, {
      tradeSizeUnits: 500,
      maxSpreadBps: 50,
    });
    expect(readySignal.shouldExecute).toBe(true);
    expect(readySignal.pairSymbol).toBe("XLM_USDC");
    expect(readySignal.side).toBe("buy");
    expect(readySignal.sizeStroops).toBe(5_000_000_000n);
    expect(readySignal.memo.bytes.length).toBe(32);

    const gatedSignal = evaluateSdexTradeSignal(sampleBook, {
      tradeSizeUnits: 500,
      maxSpreadBps: 10,
      sideOverride: "sell",
    });
    expect(gatedSignal.shouldExecute).toBe(false);
    expect(gatedSignal.side).toBe("sell");
    expect(gatedSignal.reason).toContain("exceeds max threshold");
  });
});
