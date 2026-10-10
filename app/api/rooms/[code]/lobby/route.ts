import { NextResponse } from "next/server";
import { getPublicLobby } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function GET(
  request: Request,
  context: Context,
): Promise<Response> {
  const { code } = await context.params;
  const token =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  try {
    const lobby = await getPublicLobby(code.toUpperCase(), token);
    return lobby
      ? NextResponse.json(lobby, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json(
          { error: "Room not found." },
          { status: 404, headers: { "Cache-Control": "no-store" } },
        );
  } catch {
    return NextResponse.json(
      { error: "Room service is unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
