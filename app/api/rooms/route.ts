import { NextResponse } from "next/server";
import { createRoom, getPublicRoom, isDifficulty, isMode } from "@/lib/rooms";

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.action === "create") {
      if (!isMode(body.mode) || !isDifficulty(body.difficulty))
        return NextResponse.json(
          { error: "Choose a valid mode and difficulty." },
          { status: 400 },
        );
      const { room, seat } = await createRoom({
        mode: body.mode,
        difficulty: body.difficulty,
        name: String(body.name ?? ""),
      });
      const snapshot = await getPublicRoom(room.code, seat.token);
      return NextResponse.json(
        { token: seat.token, ...snapshot },
        { status: 201 },
      );
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Could not create the room. Please try again." },
      { status: 503 },
    );
  }
}
