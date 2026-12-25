import { NextResponse } from "next/server";
import { z } from "zod";
import { stellarExpertTxUrl } from "../../../lib/stellar/config";
import {
  buildBuySharesTxXdr,
  buildClaimDividendTxXdr,
  getShareholderPosition,
  getTreasurySnapshot,
  submitSignedSorobanXdr,
} from "../../../lib/stellar/treasury";
import { isValidStellarPublicKey } from "../../../lib/stellar/wallet";

export const dynamic = "force-dynamic";

const stellarPublicKeySchema = z
  .string()
  .trim()
  .refine(isValidStellarPublicKey, "Must be a valid Stellar G... public key");

const treasuryActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("prepare_buy_shares"),
    buyer: stellarPublicKeySchema,
    numShares: z.number().int().positive().max(1_000_000),
  }),
  z.object({
    action: z.literal("prepare_claim_dividend"),
    shareholder: stellarPublicKeySchema,
  }),
  z.object({
    action: z.literal("submit_xdr"),
    signedXdr: z.string().trim().min(1, "signedXdr is required"),
  }),
]);

export async function GET(request?: Request) {
  const snapshot = await getTreasurySnapshot();
  const url = request ? new URL(request.url) : null;
  const shareholderParam = url?.searchParams.get("shareholder")?.trim();
  if (shareholderParam && isValidStellarPublicKey(shareholderParam)) {
    const shareholder = await getShareholderPosition(shareholderParam);
    return NextResponse.json({ ...snapshot, shareholder });
  }
  return NextResponse.json(snapshot);
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const parsed = treasuryActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues.map((i) => i.message).join("; "),
      },
      { status: 400 },
    );
  }

  try {
    const payload = parsed.data;
    if (payload.action === "prepare_buy_shares") {
      const unsignedXdr = await buildBuySharesTxXdr(payload.buyer, payload.numShares);
      return NextResponse.json({ ok: true, action: payload.action, unsignedXdr });
    }
    if (payload.action === "prepare_claim_dividend") {
      const unsignedXdr = await buildClaimDividendTxXdr(payload.shareholder);
      return NextResponse.json({ ok: true, action: payload.action, unsignedXdr });
    }
    const outcome = await submitSignedSorobanXdr(payload.signedXdr);
    return NextResponse.json({
      ok: true,
      action: payload.action,
      ...outcome,
      explorerUrl: stellarExpertTxUrl(outcome.hash),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Treasury action failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
