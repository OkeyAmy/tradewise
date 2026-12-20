import { NextResponse } from "next/server";
import { getTreasurySnapshot } from "@/lib/stellar/treasury";

export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await getTreasurySnapshot();
  return NextResponse.json(snapshot);
}
