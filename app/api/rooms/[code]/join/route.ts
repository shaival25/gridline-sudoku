import { NextResponse } from "next/server";
import { getPublicRoom, isCharacter, joinRoom } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };
export async function POST(
  request: Request,
  context: Context,
): Promise<Response> {
  const { code } = await context.params;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.character !== undefined && !isCharacter(body.character))
      return NextResponse.json(
        { error: "Choose Sam or Tish before joining." },
        { status: 400 },
      );
    const { seat } = await joinRoom(
      code.toUpperCase(),
      body.name,
      typeof body.token === "string" ? body.token : undefined,
      isCharacter(body.character) ? body.character : "sam",
    );
    const snapshot = await getPublicRoom(code.toUpperCase(), seat.token);
    return NextResponse.json({ token: seat.token, ...snapshot });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status =
      message === "ROOM_NOT_FOUND"
        ? 404
        : message === "ROOM_FULL"
          ? 409
          : message === "UNAUTHORIZED"
            ? 401
            : 503;
    return NextResponse.json(
      {
        error:
          status === 409
            ? "This room already has two players."
            : status === 404
              ? "Room not found."
              : "Could not join the room.",
      },
      { status },
    );
  }
}
