import { NextResponse } from "next/server";
import { z } from "zod";
import { getStellarConfig } from "../../../lib/stellar/config";
import {
  buildBuySharesTxXdr,
  buildClaimDividendTxXdr,
  getShareholderPosition,
  getTreasurySnapshot,
  submitSignedSorobanXdr,
} from "../../../lib/stellar/treasury";
import { isValidStellarPublicKey } from "../../../lib/stellar/wallet";

export const dynamic = "force-dynamic";

const StellarAddressSchema = z
  .string()
  .trim()
  .refine((addr) => isValidStellarPublicKey(addr), "Invalid Stellar public key.");

const TreasuryActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("prepare_buy_shares"),
    buyer: StellarAddressSchema,
    numShares: z.number().int().min(1).max(1_000_000),
  }),
  z.object({
    action: z.literal("prepare_claim_dividend"),
    shareholder: StellarAddressSchema,
  }),
  z.object({
    action: z.literal("submit_xdr"),
    signedXdr: z.string().trim().min(1, "signedXdr is required."),
    shareholder: StellarAddressSchema.optional(),
  }),
]);

export async function GET(request?: Request) {
  const snapshot = await getTreasurySnapshot();
  const rawUrl = request?.url;
  if (rawUrl) {
    const shareholder = new URL(rawUrl).searchParams.get("shareholder")?.trim();
    if (shareholder && isValidStellarPublicKey(shareholder)) {
      const position = await getShareholderPosition(shareholder);
      return NextResponse.json({ ...snapshot, shareholder: position });
    }
  }
  return NextResponse.json(snapshot);
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const parsed = TreasuryActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Invalid request payload.";
    return NextResponse.json(
      { error: firstIssue, issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const cfg = getStellarConfig();
  const payload = parsed.data;

  try {
    if (payload.action === "prepare_buy_shares") {
      const unsignedXdr = await buildBuySharesTxXdr(
        payload.buyer,
        payload.numShares,
      );
      return NextResponse.json({
        action: "prepare_buy_shares",
        unsignedXdr,
        network: cfg.network,
        networkPassphrase: cfg.networkPassphrase,
      });
    }

    if (payload.action === "prepare_claim_dividend") {
      const unsignedXdr = await buildClaimDividendTxXdr(payload.shareholder);
      return NextResponse.json({
        action: "prepare_claim_dividend",
        unsignedXdr,
        network: cfg.network,
        networkPassphrase: cfg.networkPassphrase,
      });
    }

    const submitted = await submitSignedSorobanXdr(payload.signedXdr);
    const [snapshot, shareholder] = await Promise.all([
      getTreasurySnapshot(),
      payload.shareholder
        ? getShareholderPosition(payload.shareholder)
        : Promise.resolve(null),
    ]);

    return NextResponse.json({
      action: "submit_xdr",
      ...submitted,
      shareholder,
      snapshot,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Soroban treasury transaction failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
