import { NextResponse } from "next/server";
import { getPublicRoom, saveNotes } from "@/lib/rooms";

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
    await saveNotes(
      code.toUpperCase(),
      body.token,
      Number(body.index),
      body.values,
    );
    const snapshot = await getPublicRoom(code.toUpperCase(), body.token);
    return snapshot
      ? NextResponse.json(snapshot)
      : NextResponse.json(
          { error: "Player session not found." },
          { status: 401 },
        );
  } catch {
    return NextResponse.json(
      { error: "Could not save notes." },
      { status: 400 },
    );
  }
}
