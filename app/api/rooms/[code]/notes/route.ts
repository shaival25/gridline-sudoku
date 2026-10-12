import { NextResponse } from "next/server";
import { saveNotes } from "@/lib/rooms";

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
    const result = await saveNotes(
      code.toUpperCase(),
      body.token,
      Number(body.index),
      body.values,
    );
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Could not save notes." },
      { status: 400 },
    );
  }
}
