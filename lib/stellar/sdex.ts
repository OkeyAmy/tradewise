import { Asset, Horizon, Operation } from "@stellar/stellar-sdk";
import { getQuoteAsset, getStellarConfig } from "./config";

export interface SdexLevel {
  price: number;
  amount: number;
}

export interface SdexOrderbookSnapshot {
  pair: string;
  baseCode: string;
  quoteCode: string;
  network: string;
  source: "horizon-live" | "testnet-reference";
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  bids: SdexLevel[];
  asks: SdexLevel[];
  fetchedAt: string;
}

export interface SdexQuote {
  pair: string;
  side: "buy" | "sell";
  inputAmount: number;
  estimatedOutput: number;
  executionPrice: number;
  spreadBps: number;
  feeXlm: number;
}

export function computeSpreadBps(bestBid: number, bestAsk: number): number {
  if (bestBid <= 0 || bestAsk <= 0 || bestAsk < bestBid) return 0;
  const mid = (bestBid + bestAsk) / 2;
  return Number((((bestAsk - bestBid) / mid) * 10_000).toFixed(2));
}

export function quoteFromOrderbook(
  book: SdexOrderbookSnapshot,
  side: "buy" | "sell",
  inputAmount: number,
): SdexQuote {
  const executionPrice = side === "buy" ? book.bestAsk : book.bestBid;
  const estimatedOutput =
    executionPrice > 0
      ? side === "buy"
        ? inputAmount / executionPrice
        : inputAmount * executionPrice
      : 0;

  return {
    pair: book.pair,
    side,
    inputAmount,
    estimatedOutput: Number(estimatedOutput.toFixed(7)),
    executionPrice,
    spreadBps: book.spreadBps,
    feeXlm: 0.00001, // 100 stroops base Stellar fee
  };
}

/**
 * Build a native Stellar DEX (SDEX) `manageBuyOffer` operation for XLM/USDC spot execution.
 */
export function buildSdexBuyOfferOperation(params: {
  buying: Asset;
  selling: Asset;
  buyAmount: string;
  price: string;
}) {
  return Operation.manageBuyOffer({
    buying: params.buying,
    selling: params.selling,
    buyAmount: params.buyAmount,
    price: params.price,
    offerId: 0,
  });
}

function referenceOrderbook(network: string, quoteCode: string): SdexOrderbookSnapshot {
  const bids: SdexLevel[] = [
    { price: 0.1148, amount: 42500 },
    { price: 0.1145, amount: 88200 },
    { price: 0.1141, amount: 120000 },
    { price: 0.1136, amount: 210500 },
  ];
  const asks: SdexLevel[] = [
    { price: 0.1152, amount: 39800 },
    { price: 0.1156, amount: 74500 },
    { price: 0.1161, amount: 112000 },
    { price: 0.1168, amount: 185000 },
  ];
  const bestBid = bids[0]!.price;
  const bestAsk = asks[0]!.price;
  const midPrice = Number(((bestBid + bestAsk) / 2).toFixed(6));

  return {
    pair: `XLM/${quoteCode}`,
    baseCode: "XLM",
    quoteCode,
    network,
    source: "testnet-reference",
    bestBid,
    bestAsk,
    midPrice,
    spreadBps: computeSpreadBps(bestBid, bestAsk),
    bids,
    asks,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Fetch live XLM/USDC orderbook depth from Stellar Horizon SDEX.
 * Falls back cleanly to a deterministic reference snapshot if Testnet orderbook is empty or offline.
 */
export async function fetchSdexOrderbook(): Promise<SdexOrderbookSnapshot> {
  const cfg = getStellarConfig();
  const server = new Horizon.Server(cfg.horizonUrl);
  const baseAsset = Asset.native();
  const quoteAsset = getQuoteAsset(cfg);

  try {
    const raw = await server.orderbook(baseAsset, quoteAsset).limit(6).call();
    const bids: SdexLevel[] = raw.bids
      .map((b) => ({ price: Number(b.price), amount: Number(b.amount) }))
      .filter((b) => Number.isFinite(b.price) && b.price > 0);
    const asks: SdexLevel[] = raw.asks
      .map((a) => ({ price: Number(a.price), amount: Number(a.amount) }))
      .filter((a) => Number.isFinite(a.price) && a.price > 0);

    if (bids.length === 0 || asks.length === 0) {
      return referenceOrderbook(cfg.network, cfg.quoteAssetCode);
    }

    const bestBid = bids[0]!.price;
    const bestAsk = asks[0]!.price;
    const midPrice = Number(((bestBid + bestAsk) / 2).toFixed(6));

    return {
      pair: `XLM/${cfg.quoteAssetCode}`,
      baseCode: "XLM",
      quoteCode: cfg.quoteAssetCode,
      network: cfg.network,
      source: "horizon-live",
      bestBid,
      bestAsk,
      midPrice,
      spreadBps: computeSpreadBps(bestBid, bestAsk),
      bids: bids.slice(0, 5),
      asks: asks.slice(0, 5),
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return referenceOrderbook(cfg.network, cfg.quoteAssetCode);
  }
}
