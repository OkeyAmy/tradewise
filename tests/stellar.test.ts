import { Asset, Operation } from "@stellar/stellar-sdk";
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
import {
  buildSdexBuyOfferOperation,
  computeSpreadBps,
  quoteFromOrderbook,
  type SdexOrderbookSnapshot,
} from "../lib/stellar/sdex";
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

  it("handles non-positive and inverted orderbooks by returning 0 spread", () => {
    // bestBid <= 0
    expect(computeSpreadBps(0, 0.1152)).toBe(0);
    expect(computeSpreadBps(-0.1148, 0.1152)).toBe(0);

    // bestAsk <= 0
    expect(computeSpreadBps(0.1148, 0)).toBe(0);
    expect(computeSpreadBps(0.1148, -0.05)).toBe(0);

    // inverted orderbook: bestAsk < bestBid
    expect(computeSpreadBps(0.12, 0.11)).toBe(0);
    expect(computeSpreadBps(1.5, 1.49)).toBe(0);

    // identical prices: zero spread
    expect(computeSpreadBps(0.115, 0.115)).toBe(0);
  });

  it("calculates exact basis-point spreads with 2 decimal precision", () => {
    // Standard spread: (0.1152 - 0.1148) / 0.115 * 10000 = 34.7826... -> 34.78
    expect(computeSpreadBps(0.1148, 0.1152)).toBe(34.78);

    // 1% spread around 1.005: 0.01 / 1.005 * 10000 = 99.5024... -> 99.5
    expect(computeSpreadBps(1.0, 1.01)).toBe(99.5);

    // Wider spread: (0.20 - 0.10) / 0.15 * 10000 = 6666.666... -> 6666.67
    expect(computeSpreadBps(0.1, 0.2)).toBe(6666.67);
  });

  it("evaluates buy and sell quotes with exact 7-decimal precision and handles zero amounts", () => {
    const book: SdexOrderbookSnapshot = {
      pair: "XLM/USDC",
      baseCode: "XLM",
      quoteCode: "USDC",
      network: "testnet",
      source: "testnet-reference",
      bestBid: 0.1148,
      bestAsk: 0.1153,
      midPrice: 0.11505,
      spreadBps: 43.46,
      bids: [{ price: 0.1148, amount: 50000 }],
      asks: [{ price: 0.1153, amount: 50000 }],
      fetchedAt: "2026-01-01T00:00:00.000Z",
    };

    // Buy side with repeating decimals: 100 / 0.1153 = 867.3026886383348... -> 867.3026886
    const buyQuote = quoteFromOrderbook(book, "buy", 100);
    expect(buyQuote.side).toBe("buy");
    expect(buyQuote.inputAmount).toBe(100);
    expect(buyQuote.executionPrice).toBe(0.1153);
    expect(buyQuote.estimatedOutput).toBe(867.3026886);
    expect(buyQuote.feeXlm).toBe(0.00001);

    // Buy side with zero input
    const zeroBuy = quoteFromOrderbook(book, "buy", 0);
    expect(zeroBuy.estimatedOutput).toBe(0);

    // Sell side with 7-decimal precision: 123.4567891 * 0.1148 = 14.17283938868 -> 14.1728394
    const sellQuote = quoteFromOrderbook(book, "sell", 123.4567891);
    expect(sellQuote.side).toBe("sell");
    expect(sellQuote.inputAmount).toBe(123.4567891);
    expect(sellQuote.executionPrice).toBe(0.1148);
    expect(sellQuote.estimatedOutput).toBe(14.1728394);
    expect(sellQuote.feeXlm).toBe(0.00001);

    // Sell side with zero input
    const zeroSell = quoteFromOrderbook(book, "sell", 0);
    expect(zeroSell.estimatedOutput).toBe(0);

    // Zero execution price on orderbook fallback
    const zeroBook: SdexOrderbookSnapshot = {
      ...book,
      bestBid: 0,
      bestAsk: 0,
    };
    expect(quoteFromOrderbook(zeroBook, "buy", 50).estimatedOutput).toBe(0);
    expect(quoteFromOrderbook(zeroBook, "sell", 50).estimatedOutput).toBe(0);
  });

  it("builds native Stellar DEX manageBuyOffer operation with exact parameters", () => {
    const buying = Asset.native();
    const selling = new Asset(
      "USDC",
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    );

    const op = buildSdexBuyOfferOperation({
      buying,
      selling,
      buyAmount: "250.75",
      price: "0.1152",
    });

    const parsed = Operation.fromXDRObject(op);
    expect(parsed.type).toBe("manageBuyOffer");
    expect(parsed.buyAmount).toBe("250.7500000");
    expect(parsed.price).toBe("0.1152");
    expect(parsed.offerId).toBe("0");
    expect(parsed.buying.isNative()).toBe(true);
    expect(parsed.selling.getCode()).toBe("USDC");
    expect(parsed.selling.getIssuer()).toBe(
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    );
  });
});
