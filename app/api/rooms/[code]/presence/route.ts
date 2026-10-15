import { NextResponse } from "next/server";
import { savePresence } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };
export async function POST(request: Request, context: Context): Promise<Response> {
  const { code } = await context.params;
  try {
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.token !== "string" || typeof body.session !== "string")
      return NextResponse.json({ error: "Player session required." }, { status: 401 });
    if (typeof body.focused !== "boolean" || !Number.isSafeInteger(body.sequence) || Number(body.sequence) < 1)
      return NextResponse.json({ error: "Invalid presence." }, { status: 400 });
    return NextResponse.json(await savePresence(code.toUpperCase(), body.token, body.session, Number(body.sequence), body.focused), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: "Could not confirm player readiness." }, {
      status: message === "UNAUTHORIZED" ? 401 : message === "ROOM_NOT_FOUND" ? 404 : 503,
    });
  }
}
