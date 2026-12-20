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
