import {
  Address,
  Contract,
  hash,
  Keypair,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { getStellarConfig, parseStroops, stellarExpertTxUrl } from "./config";
import { quoteFromOrderbook, type SdexOrderbookSnapshot, type SdexQuote } from "./sdex";

export interface TreasuryConfigView {
  admin: string;
  operator: string;
  quoteAsset: string;
  sharePriceStroops: string;
  maxShares: number;
  totalSharesSold: number;
  totalDividendsDistributedStroops: string;
  totalRealizedPnlStroops: string;
  killed: boolean;
  killReason: string;
}

export interface TradeRecordView {
  id: number;
  pair: string;
  side: "buy" | "sell";
  sizeStroops: string;
  priceStroops: string;
  pnlStroops: string;
  memoHash: string;
  timestamp: number;
}

export interface DividendRoundView {
  roundId: number;
  totalAmountStroops: string;
  totalSharesAtRound: number;
  perShareScaled: string;
  timestamp: number;
}

export interface ShareholderPositionView {
  address: string;
  shares: number;
  claimableDividendsStroops: string;
  claimedDividendsStroops: string;
}

export interface TreasurySnapshot {
  source: "soroban-live" | "testnet-demo";
  network: string;
  contractId: string | null;
  quoteAssetCode: string;
  config: TreasuryConfigView;
  trades: TradeRecordView[];
  dividendRounds: DividendRoundView[];
}

const DEMO_SNAPSHOT: Omit<TreasurySnapshot, "network" | "quoteAssetCode"> = {
  source: "testnet-demo",
  contractId: null,
  config: {
    admin: "GADMIN7TRADEWISE7STELLAR7TREASURY7TESTNET7ADMIN7KEY77777",
    operator: "GOPER7TRADEWISE7SDEX7AGENT7OPERATOR7TESTNET7KEY777777777",
    quoteAsset: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    sharePriceStroops: "100000000", // 10.0000000 USDC per share
    maxShares: 10_000,
    totalSharesSold: 3_420,
    totalDividendsDistributedStroops: "18450000000", // 1,845.00 USDC
    totalRealizedPnlStroops: "24185000000", // +2,418.50 USDC
    killed: false,
    killReason: "",
  },
  trades: [
    {
      id: 4,
      pair: "XLM_USDC",
      side: "sell",
      sizeStroops: "125000000000",
      priceStroops: "1154000",
      pnlStroops: "6120000000",
      memoHash: "a8f4c19e22b07d44e91f66c83b120d55e19a4c77f03b8d12c4e5f6a7b8c9d0e1",
      timestamp: 1750014400,
    },
    {
      id: 3,
      pair: "XLM_USDC",
      side: "buy",
      sizeStroops: "118000000000",
      priceStroops: "1147000",
      pnlStroops: "4850000000",
      memoHash: "7c3b9104d5e82f11a904c2e78b61d305f4a2e8c1b9d7036a5e4f2c1d8b7a6958",
      timestamp: 1750010800,
    },
    {
      id: 2,
      pair: "EURC_USDC",
      side: "sell",
      sizeStroops: "84000000000",
      priceStroops: "10820000",
      pnlStroops: "7915000000",
      memoHash: "4e19a7c2d8f03b65e12c9a4f7d8b0e31c6a5f2d9e8b7410c3a2f5e6d9b8c7a14",
      timestamp: 1750007200,
    },
    {
      id: 1,
      pair: "XLM_USDC",
      side: "buy",
      sizeStroops: "95000000000",
      priceStroops: "1139000",
      pnlStroops: "5300000000",
      memoHash: "19d2f4a8c7e10b35d6f9a2c4e8b1d307f5a9c2e4b6d8013f7a5c9e2b4d6f8a02",
      timestamp: 1750003600,
    },
  ],
  dividendRounds: [
    {
      roundId: 2,
      totalAmountStroops: "10450000000", // 1,045.00 USDC
      totalSharesAtRound: 3_420,
      perShareScaled: "3055555555555555",
      timestamp: 1750015000,
    },
    {
      roundId: 1,
      totalAmountStroops: "8000000000", // 800.00 USDC
      totalSharesAtRound: 2_500,
      perShareScaled: "3200000000000000",
      timestamp: 1750008000,
    },
  ],
};

function toHex(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) {
    return Array.from(value, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return "";
}

async function simulateRead<T>(
  server: rpc.Server,
  contractId: string,
  method: string,
  args: ReturnType<typeof nativeToScVal>[] = [],
): Promise<T> {
  const cfg = getStellarConfig();
  const contract = new Contract(contractId);
  // Read-only Soroban simulation uses a dummy source account
  const dummyAccount = await server.getAccount(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  );
  const tx = new TransactionBuilder(dummyAccount, {
    fee: BASE_FEE,
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    throw new Error(`Soroban simulation failed for ${method}`);
  }
  return scValToNative(sim.result.retval) as T;
}

/**
 * Fetch the TradeWise Soroban treasury state.
 * Queries live Soroban RPC when `NEXT_PUBLIC_TREASURY_CONTRACT_ID` is configured,
 * and falls back to the deterministic Testnet reference snapshot otherwise.
 */
export async function getTreasurySnapshot(): Promise<TreasurySnapshot> {
  const cfg = getStellarConfig();
  if (!cfg.treasuryContractId) {
    return {
      ...DEMO_SNAPSHOT,
      network: cfg.network,
      quoteAssetCode: cfg.quoteAssetCode,
    };
  }

  try {
    const server = new rpc.Server(cfg.sorobanRpcUrl);
    const rawConfig = await simulateRead<Record<string, unknown>>(
      server,
      cfg.treasuryContractId,
      "get_config",
    );
    const tradeCount = Number(
      await simulateRead<bigint | number>(server, cfg.treasuryContractId, "trade_count"),
    );
    const roundCount = Number(
      await simulateRead<bigint | number>(
        server,
        cfg.treasuryContractId,
        "dividend_round_count",
      ),
    );

    const trades: TradeRecordView[] = [];
    const startTrade = Math.max(1, tradeCount - 9);
    for (let id = tradeCount; id >= startTrade; id--) {
      const rec = await simulateRead<Record<string, unknown>>(
        server,
        cfg.treasuryContractId,
        "get_trade",
        [nativeToScVal(BigInt(id), { type: "u64" })],
      );
      trades.push({
        id: Number(rec.id),
        pair: String(rec.pair),
        side: String(rec.side) === "sell" ? "sell" : "buy",
        sizeStroops: String(rec.size_stroops),
        priceStroops: String(rec.price_stroops),
        pnlStroops: String(rec.pnl_stroops),
        memoHash: toHex(rec.memo_hash),
        timestamp: Number(rec.timestamp),
      });
    }

    const dividendRounds: DividendRoundView[] = [];
    const startRound = Math.max(1, roundCount - 9);
    for (let rid = roundCount; rid >= startRound; rid--) {
      const rnd = await simulateRead<Record<string, unknown>>(
        server,
        cfg.treasuryContractId,
        "get_dividend_round",
        [nativeToScVal(BigInt(rid), { type: "u64" })],
      );
      dividendRounds.push({
        roundId: Number(rnd.round_id),
        totalAmountStroops: String(rnd.total_amount_stroops),
        totalSharesAtRound: Number(rnd.total_shares_at_round),
        perShareScaled: String(rnd.per_share_scaled),
        timestamp: Number(rnd.timestamp),
      });
    }

    return {
      source: "soroban-live",
      network: cfg.network,
      contractId: cfg.treasuryContractId,
      quoteAssetCode: cfg.quoteAssetCode,
      config: {
        admin: String(rawConfig.admin),
        operator: String(rawConfig.operator),
        quoteAsset: String(rawConfig.quote_asset),
        sharePriceStroops: String(rawConfig.share_price_stroops),
        maxShares: Number(rawConfig.max_shares),
        totalSharesSold: Number(rawConfig.total_shares_sold),
        totalDividendsDistributedStroops: String(rawConfig.total_dividends_distributed),
        totalRealizedPnlStroops: String(rawConfig.total_realized_pnl),
        killed: Boolean(rawConfig.killed),
        killReason: String(rawConfig.kill_reason ?? ""),
      },
      trades,
      dividendRounds,
    };
  } catch {
    return {
      ...DEMO_SNAPSHOT,
      network: cfg.network,
      contractId: cfg.treasuryContractId,
      quoteAssetCode: cfg.quoteAssetCode,
    };
  }
}

/**
 * Prepare an unsigned Soroban transaction XDR for `buy_shares(buyer, num_shares)`.
 */
export async function buildBuySharesTxXdr(
  buyerPublicKey: string,
  numShares: number,
): Promise<string> {
  const cfg = getStellarConfig();
  if (!cfg.treasuryContractId) {
    throw new Error(
      "NEXT_PUBLIC_TREASURY_CONTRACT_ID is not configured. Deploy stellar/contracts/agent-treasury first.",
    );
  }

  const server = new rpc.Server(cfg.sorobanRpcUrl);
  const account = await server.getAccount(buyerPublicKey);
  const contract = new Contract(cfg.treasuryContractId);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "buy_shares",
        new Address(buyerPublicKey).toScVal(),
        nativeToScVal(BigInt(numShares), { type: "u64" }),
      ),
    )
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(tx);
  return prepared.toXDR();
}

/**
 * Prepare an unsigned Soroban transaction XDR for `claim_dividend(shareholder)`.
 */
export async function buildClaimDividendTxXdr(
  shareholderPublicKey: string,
): Promise<string> {
  const cfg = getStellarConfig();
  if (!cfg.treasuryContractId) {
    throw new Error(
      "NEXT_PUBLIC_TREASURY_CONTRACT_ID is not configured. Deploy stellar/contracts/agent-treasury first.",
    );
  }

  const server = new rpc.Server(cfg.sorobanRpcUrl);
  const account = await server.getAccount(shareholderPublicKey);
  const contract = new Contract(cfg.treasuryContractId);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(
      contract.call("claim_dividend", new Address(shareholderPublicKey).toScVal()),
    )
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(tx);
  return prepared.toXDR();
}


export interface TradeMemoHashParams {
  pair: string;
  side: "buy" | "sell";
  sizeStroops: bigint | string;
  priceStroops: bigint | string;
  pnlStroops: bigint | string;
  snapshotFetchedAt: string;
}

export interface TradeMemoHashResult {
  bytes: Uint8Array;
  hex: string;
  canonicalPayload: string;
}

export interface SdexSignalOptions {
  tradeSizeUnits?: number;
  maxSpreadBps?: number;
  sideOverride?: "buy" | "sell";
}

export interface SdexTradeSignal {
  pairSymbol: string;
  side: "buy" | "sell";
  shouldExecute: boolean;
  reason: string;
  quote: SdexQuote;
  sizeStroops: bigint;
  priceStroops: bigint;
  pnlStroops: bigint;
  snapshotFetchedAt: string;
  memo: TradeMemoHashResult;
}

export function normalizeTradePairSymbol(pair: string): string {
  const cleaned = pair.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  if (!cleaned || cleaned.length > 32) {
    throw new Error(`Invalid Soroban trade pair symbol: "${pair}"`);
  }
  return cleaned;
}

/**
 * Compute a deterministic 32-byte SHA-256 `memo_hash` from trade parameters
 * and the SDEX orderbook snapshot timestamp.
 */
export function computeTradeMemoHash(params: TradeMemoHashParams): TradeMemoHashResult {
  const pairSymbol = normalizeTradePairSymbol(params.pair);
  const size = BigInt(params.sizeStroops);
  const price = BigInt(params.priceStroops);
  const pnl = BigInt(params.pnlStroops);
  const fetchedAt = params.snapshotFetchedAt.trim();
  if (!fetchedAt) {
    throw new Error("snapshotFetchedAt timestamp is required for deterministic memo_hash");
  }
  if (size <= 0n || price <= 0n) {
    throw new Error("sizeStroops and priceStroops must be positive integers");
  }

  const canonicalPayload = [
    "tradewise:v1",
    `pair=${pairSymbol}`,
    `side=${params.side}`,
    `size=${size.toString()}`,
    `price=${price.toString()}`,
    `pnl=${pnl.toString()}`,
    `fetchedAt=${fetchedAt}`,
  ].join("|");

  const digest = hash(Buffer.from(canonicalPayload, "utf8"));
  const bytes = new Uint8Array(digest.buffer, digest.byteOffset, digest.byteLength);
  return {
    bytes,
    hex: toHex(bytes),
    canonicalPayload,
  };
}

/**
 * Evaluate a live SDEX orderbook snapshot and construct a deterministic trade signal
 * with canonical 32-byte SHA-256 `memo_hash`.
 */
export function evaluateSdexTradeSignal(
  book: SdexOrderbookSnapshot,
  options: SdexSignalOptions = {},
): SdexTradeSignal {
  const tradeSizeUnits = options.tradeSizeUnits ?? 1_000;
  const maxSpreadBps = options.maxSpreadBps ?? 100;
  if (!Number.isFinite(tradeSizeUnits) || tradeSizeUnits <= 0) {
    throw new Error("tradeSizeUnits must be a positive number");
  }

  const bidDepth = book.bids.reduce((acc, level) => acc + level.amount, 0);
  const askDepth = book.asks.reduce((acc, level) => acc + level.amount, 0);
  const side: "buy" | "sell" =
    options.sideOverride ?? (bidDepth >= askDepth ? "buy" : "sell");

  const inputAmount =
    side === "buy" ? Number((tradeSizeUnits * book.bestAsk).toFixed(7)) : tradeSizeUnits;
  const quote = quoteFromOrderbook(book, side, inputAmount);
  const sizeStroops = parseStroops(tradeSizeUnits.toFixed(7));
  const priceStroops = parseStroops(quote.executionPrice.toFixed(7));
  const edgePriceDiff = Math.abs(book.midPrice - quote.executionPrice);
  const estimatedEdgeUnits = Number((tradeSizeUnits * edgePriceDiff).toFixed(7));
  const pnlStroops =
    side === "sell"
      ? parseStroops(estimatedEdgeUnits.toFixed(7))
      : -parseStroops(estimatedEdgeUnits.toFixed(7));

  const validBook = book.bestBid > 0 && book.bestAsk >= book.bestBid;
  const withinSpread = book.spreadBps <= maxSpreadBps;
  const shouldExecute = validBook && withinSpread;
  const reason = !validBook
    ? "Invalid or empty SDEX orderbook levels"
    : !withinSpread
      ? `Spread ${book.spreadBps} bps exceeds max threshold ${maxSpreadBps} bps`
      : `Spread ${book.spreadBps} bps within ${maxSpreadBps} bps threshold (${side} bias)`;

  const pairSymbol = normalizeTradePairSymbol(book.pair);
  const memo = computeTradeMemoHash({
    pair: pairSymbol,
    side,
    sizeStroops,
    priceStroops,
    pnlStroops,
    snapshotFetchedAt: book.fetchedAt,
  });

  return {
    pairSymbol,
    side,
    shouldExecute,
    reason,
    quote,
    sizeStroops,
    priceStroops,
    pnlStroops,
    snapshotFetchedAt: book.fetchedAt,
    memo,
  };
}

export interface SubmitRecordTradeParams {
  operatorSecret: string;
  signal: SdexTradeSignal;
  contractId?: string;
}

export interface RecordTradeSubmissionResult {
  txHash: string;
  expertTxUrl: string;
  tradeId: number | null;
  operatorPublicKey: string;
  memoHashHex: string;
}

/**
 * Submit `record_trade(operator, pair, side, size_stroops, price_stroops, pnl_stroops, memo_hash)`
 * to the deployed Soroban `AgentTreasuryContract` and await ledger confirmation.
 */
export async function submitRecordTrade(
  params: SubmitRecordTradeParams,
): Promise<RecordTradeSubmissionResult> {
  const cfg = getStellarConfig();
  const contractId = params.contractId?.trim() || cfg.treasuryContractId;
  if (!contractId) {
    throw new Error(
      "NEXT_PUBLIC_TREASURY_CONTRACT_ID is not configured. Deploy stellar/contracts/agent-treasury first.",
    );
  }

  const keypair = Keypair.fromSecret(params.operatorSecret.trim());
  const operatorPublicKey = keypair.publicKey();
  const server = new rpc.Server(cfg.sorobanRpcUrl);
  const account = await server.getAccount(operatorPublicKey);
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "record_trade",
        new Address(operatorPublicKey).toScVal(),
        xdr.ScVal.scvSymbol(params.signal.pairSymbol),
        xdr.ScVal.scvSymbol(params.signal.side),
        nativeToScVal(params.signal.sizeStroops, { type: "i128" }),
        nativeToScVal(params.signal.priceStroops, { type: "i128" }),
        nativeToScVal(params.signal.pnlStroops, { type: "i128" }),
        xdr.ScVal.scvBytes(Buffer.from(params.signal.memo.bytes)),
      ),
    )
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(tx);
  prepared.sign(keypair);

  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`Soroban sendTransaction failed (${sent.hash})`);
  }

  let tradeId: number | null = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      if (res.returnValue) {
        tradeId = Number(scValToNative(res.returnValue));
      }
      break;
    }
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Soroban record_trade failed on-chain (${sent.hash})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }

  return {
    txHash: sent.hash,
    expertTxUrl: stellarExpertTxUrl(sent.hash, cfg),
    tradeId,
    operatorPublicKey,
    memoHashHex: params.signal.memo.hex,
  };
}
