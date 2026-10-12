import { getPublicRoom } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };
const encoder = new TextEncoder();

export async function GET(request: Request, context: Context): Promise<Response> {
  const { code: rawCode } = await context.params;
  const code = rawCode.toUpperCase();
  const token = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "");
  if (!token) return new Response(null, { status: 401 });

  const initial = await getPublicRoom(code, token);
  if (!initial) return new Response(null, { status: 401 });

  let stopped = request.signal.aborted;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stop = (): void => {
    stopped = true;
    try {
      controller?.close();
    } catch {
      // The consumer already closed the stream.
    }
  };
  request.signal.addEventListener("abort", stop, { once: true });
  const body = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      streamController.enqueue(encoder.encode(JSON.stringify(initial) + "\n"));
      const startedAt = Date.now();
      let version = initial.version;
      let heartbeatAt = startedAt;
      void (async () => {
        try {
          while (!stopped && Date.now() - startedAt < 20_000) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            if (stopped) break;
            const current = await getPublicRoom(code, token);
            if (!current) break;
            if (current.version !== version) {
              streamController.enqueue(
                encoder.encode(JSON.stringify(current) + "\n"),
              );
              version = current.version;
              heartbeatAt = Date.now();
            } else if (Date.now() - heartbeatAt >= 10_000) {
              streamController.enqueue(encoder.encode('{"ping":true}\n'));
              heartbeatAt = Date.now();
            }
          }
        } catch {
          // A transient read failure ends this bounded stream; clients reconnect.
        } finally {
          request.signal.removeEventListener("abort", stop);
          if (!stopped) {
            stopped = true;
            try {
              streamController.close();
            } catch {
              // The consumer already closed the stream.
            }
          }
        }
      })();
    },
    cancel() {
      stopped = true;
      request.signal.removeEventListener("abort", stop);
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
    },
  });
}
