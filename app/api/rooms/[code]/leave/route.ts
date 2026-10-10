import { NextResponse } from "next/server";
import { leaveRoom } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };
export async function POST(
  request: Request,
  context: Context,
): Promise<Response> {
  const { code } = await context.params;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.token !== "string")
      return NextResponse.json(
        { error: "Player session required." },
        { status: 401 },
      );
    await leaveRoom(code.toUpperCase(), body.token);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const unauthorized =
      error instanceof Error && error.message === "UNAUTHORIZED";
    return NextResponse.json(
      {
        error: unauthorized
          ? "Player session not found."
          : "Could not leave the room.",
      },
      { status: unauthorized ? 401 : 503 },
    );
  }
}
