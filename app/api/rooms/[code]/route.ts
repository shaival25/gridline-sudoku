import { NextResponse } from "next/server";
import { getPublicRoom } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };
export async function GET(
  request: Request,
  context: Context,
): Promise<Response> {
  const { code } = await context.params;
  const token =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  try {
    const snapshot = await getPublicRoom(code.toUpperCase(), token);
    return snapshot
      ? NextResponse.json(snapshot)
      : NextResponse.json(
          { error: "Room or player session not found." },
          { status: 404 },
        );
  } catch {
    return NextResponse.json(
      { error: "Room service is unavailable." },
      { status: 503 },
    );
  }
}
