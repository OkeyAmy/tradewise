import { NextRequest, NextResponse } from "next/server";
import { fetchSdexOrderbook, quoteFromOrderbook } from "@/lib/stellar/sdex";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const book = await fetchSdexOrderbook();
  const amountParam = request.nextUrl.searchParams.get("amount");
  const sideParam = request.nextUrl.searchParams.get("side");

  const amount = amountParam ? Number(amountParam) : 100;
  const side = sideParam === "sell" ? "sell" : "buy";
  const quote =
    Number.isFinite(amount) && amount > 0
      ? quoteFromOrderbook(book, side, amount)
      : null;

  return NextResponse.json({
    orderbook: book,
    quote,
  });
}
