import { formatStroops, getStellarConfig, stellarExpertContractUrl } from "../lib/stellar/config";
import { fetchSdexOrderbook } from "../lib/stellar/sdex";
import { evaluateSdexTradeSignal, submitRecordTrade } from "../lib/stellar/treasury";

interface RunnerCliOptions {
  execute: boolean;
  tradeSizeUnits: number;
  maxSpreadBps: number;
  sideOverride?: "buy" | "sell";
}

function parseCliArgs(argv: string[]): RunnerCliOptions {
  let execute = false;
  let tradeSizeUnits = 1_000;
  let maxSpreadBps = 100;
  let sideOverride: "buy" | "sell" | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--execute") {
      execute = true;
    } else if (arg === "--dry-run") {
      execute = false;
    } else if (arg === "--size" && argv[i + 1]) {
      tradeSizeUnits = Number(argv[++i]);
    } else if (arg === "--max-spread-bps" && argv[i + 1]) {
      maxSpreadBps = Number(argv[++i]);
    } else if (arg === "--side" && (argv[i + 1] === "buy" || argv[i + 1] === "sell")) {
      sideOverride = argv[++i] as "buy" | "sell";
    }
  }

  return { execute, tradeSizeUnits, maxSpreadBps, sideOverride };
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const modeLabel = cli.execute ? "EXECUTE (Testnet Soroban)" : "DRY-RUN";
  const cfg = getStellarConfig();

  console.log(`[TradeWise Operator Runner] Mode: ${modeLabel} | Network: ${cfg.network}`);
  const book = await fetchSdexOrderbook();
  const signal = evaluateSdexTradeSignal(book, {
    tradeSizeUnits: cli.tradeSizeUnits,
    maxSpreadBps: cli.maxSpreadBps,
    sideOverride: cli.sideOverride,
  });

  console.log(`  SDEX Pair         : ${book.pair} (${book.source})`);
  console.log(`  Snapshot Time     : ${signal.snapshotFetchedAt}`);
  console.log(`  Best Bid / Ask    : ${book.bestBid} / ${book.bestAsk} (spread ${book.spreadBps} bps)`);
  console.log(`  Signal Decision   : ${signal.shouldExecute ? "READY" : "SKIP"} — ${signal.reason}`);
  console.log(`  Trade Side & Size : ${signal.side.toUpperCase()} ${formatStroops(signal.sizeStroops, 4)} XLM @ ${formatStroops(signal.priceStroops, 6)} ${book.quoteCode}`);
  console.log(`  Estimated PnL     : ${formatStroops(signal.pnlStroops, 4)} ${book.quoteCode}`);
  console.log(`  Canonical Payload : ${signal.memo.canonicalPayload}`);
  console.log(`  SHA-256 memo_hash : ${signal.memo.hex}`);
  if (cfg.treasuryContractId) {
    console.log(`  Treasury Contract : ${stellarExpertContractUrl(cfg.treasuryContractId, cfg)}`);
  }

  if (!cli.execute) {
    console.log("\nDry-run complete. Pass --execute with TRADEWISE_OPERATOR_SECRET to submit record_trade.");
    return;
  }

  if (!signal.shouldExecute) {
    console.log("\nSignal threshold not met; skipping on-chain record_trade submission.");
    return;
  }

  const operatorSecret =
    process.env.TRADEWISE_OPERATOR_SECRET?.trim() ||
    process.env.STELLAR_OPERATOR_SECRET?.trim();
  if (!operatorSecret) {
    throw new Error("TRADEWISE_OPERATOR_SECRET is required when running with --execute.");
  }

  const result = await submitRecordTrade({ operatorSecret, signal });
  console.log(`\nSubmitted Soroban record_trade (trade_id=${result.tradeId ?? "pending"}):`);
  console.log(`  Operator          : ${result.operatorPublicKey}`);
  console.log(`  Transaction Hash  : ${result.txHash}`);
  console.log(`  Stellar Expert    : ${result.expertTxUrl}`);
}

main().catch((err) => {
  console.error("[TradeWise Operator Runner] Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
