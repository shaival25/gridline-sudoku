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
    let status = 503;
    if (message === "ROOM_NOT_FOUND") status = 404;
    else if (message === "ROOM_FULL" || message === "CHARACTER_TAKEN")
      status = 409;
    else if (message === "UNAUTHORIZED") status = 401;
    let explanation = "Could not join the room.";
    if (message === "CHARACTER_TAKEN")
      explanation = "That character is already taken. Choose the other character.";
    else if (message === "ROOM_FULL")
      explanation = "This room already has two players.";
    else if (message === "ROOM_NOT_FOUND") explanation = "Room not found.";
    return NextResponse.json(
      { error: explanation },
      { status },
    );
  }
}
