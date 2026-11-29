// push-bridge — thin edge Worker + PushHub Durable Object.
//
// Flow:
//   Producer POSTs JSON to /hook/<uuidv4> (capability URL, no header auth).
//   Edge validates UUID, size (64 KiB), JSON shape, forwards to the DO.
//   DO fans the body out to every connected websocket.
//   Consumers connect to GET /ws with `Authorization: Bearer <WS_SECRET>`;
//   the DO accepts the socket (hibernation API) and holds it.
//
// Identity: a client may send {"type":"hello","fqdn":...} after connecting;
// the DO stores it as the socket attachment (memory only). This feeds the
// future singleton TODO (close an older socket when a new one with the same
// fqdn arrives) — NOT implemented here.
//
// Routes:
//   GET  /  or /health     -> 200 {"ok": true}
//   POST /hook/<uuidv4>    -> 202 {"accepted": true, "event_id", "delivered_to"}
//                              wrong UUID -> 404; non-POST -> 405;
//                              non-JSON -> 400; missing event_id -> 400;
//                              body > 64 KiB -> 413
//   GET  /ws               -> 101 websocket (Bearer WS_SECRET required; else 401)
//   anything else          -> 404

const MAX_BODY_BYTES = 64 * 1024;

// Constant-time string compare so secret checks don't leak via timing.
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export class PushHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // event_id -> first-seen timestamp, insertion-ordered; capped at ~100.
    // In-memory only: a DO eviction loses the dedup set, which is fine.
    this.seen = new Map();
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/ws") {
      if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
        return new Response("expected websocket", { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      // Hibernation API: the DO wakes on message/close/error.
      this.state.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/broadcast" && request.method === "POST") {
      const bodyText = await request.text();
      let data;
      try {
        data = JSON.parse(bodyText);
      } catch {
        return new Response("invalid json", { status: 400 });
      }
      const eventId = data.event_id;
      if (typeof eventId === "string" && eventId !== "" && this.seen.has(eventId)) {
        return Response.json({ accepted: true, duplicate: true, delivered_to: 0 });
      }
      if (typeof eventId === "string" && eventId !== "") {
        this.seen.set(eventId, Date.now());
        while (this.seen.size > 100) {
          this.seen.delete(this.seen.keys().next().value);
        }
      }
      let delivered = 0;
      for (const ws of this.state.getWebSockets()) {
        try {
          ws.send(bodyText);
          delivered++;
        } catch {
          // Dead socket: dropped on close/error; nothing to clean up here.
        }
      }
      return Response.json({ accepted: true, duplicate: false, delivered_to: delivered });
    }

    return new Response("not found", { status: 404 });
  }

  // Hibernation handlers.
  async webSocketMessage(ws, message) {
    try {
      const data = JSON.parse(message);
      if (data && data.type === "hello" && typeof data.fqdn === "string") {
        ws.serializeAttachment({ fqdn: data.fqdn });
      }
    } catch {
      // Non-JSON frames are ignored.
    }
  }

  async webSocketClose(ws) {
    // Attachment dies with the socket; nothing to persist.
  }

  async webSocketError(ws) {
    // Socket is dead; getWebSockets() will no longer return it.
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === "/" || pathname === "/health") {
      return Response.json({ ok: true });
    }

    if (pathname.startsWith("/hook/")) {
      // UUID check first: wrong UUID 404s for any method, revealing nothing.
      const uuid = pathname.slice("/hook/".length);
      if (!timingSafeEqual(uuid, env.HOOK_UUID || "")) {
        return new Response("not found", { status: 404 });
      }
      if (request.method !== "POST") {
        return new Response("method not allowed", { status: 405 });
      }
      const contentLength = Number(request.headers.get("content-length") || "0");
      if (contentLength > MAX_BODY_BYTES) {
        return new Response("payload too large", { status: 413 });
      }
      const bodyText = await request.text();
      if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) {
        return new Response("payload too large", { status: 413 });
      }
      let data;
      try {
        data = JSON.parse(bodyText);
      } catch {
        return new Response("invalid json", { status: 400 });
      }
      if (typeof data.event_id !== "string" || data.event_id.length === 0) {
        return new Response("event_id required", { status: 400 });
      }
      const stub = env.PUSH_HUB.get(env.PUSH_HUB.idFromName("hub"));
      const res = await stub.fetch(
        new Request("https://do/broadcast", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: bodyText,
        }),
      );
      const result = await res.json().catch(() => ({}));
      return Response.json(
        { accepted: true, event_id: data.event_id, delivered_to: result.delivered_to ?? 0 },
        { status: 202 },
      );
    }

    if (pathname === "/ws") {
      if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
        return new Response("expected websocket upgrade", { status: 426 });
      }
      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
      if (!timingSafeEqual(token, env.WS_SECRET || "")) {
        return new Response("unauthorized", { status: 401 });
      }
      const stub = env.PUSH_HUB.get(env.PUSH_HUB.idFromName("hub"));
      return stub.fetch(new Request("https://do/ws", request));
    }

    return new Response("not found", { status: 404 });
  },
};
