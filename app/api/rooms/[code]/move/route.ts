import { NextResponse } from "next/server";
import { enterMove } from "@/lib/rooms";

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
    const result = await enterMove(
      code.toUpperCase(),
      body.token,
      Number(body.index),
      Number(body.value),
    );
    return NextResponse.json({
      room: result.room,
      version: result.version,
      outcome: result.outcome,
      points: result.points,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status =
      message === "ROOM_NOT_FOUND"
        ? 404
        : message === "UNAUTHORIZED"
          ? 401
          : message === "GAME_PAUSED"
            ? 409
            : message === "INVALID_MOVE"
            ? 400
            : 503;
    return NextResponse.json(
      {
        error:
          status === 409 ? "Game paused. Both players must return before playing." : status === 400
            ? "That move is not available."
            : "Could not save the move.",
      },
      { status },
    );
  }
}
