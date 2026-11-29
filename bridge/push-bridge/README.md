# push-bridge

A Cloudflare Worker plus one Durable Object (`PushHub`) that receives
webhook posts and fans them out to every connected websocket.

## Routes

- `GET /` or `/health` → `200 {"ok": true}`
- `POST /hook/<uuidv4>` → `202 {"accepted": true, "event_id", "delivered_to"}`
  - The UUID is a capability URL: no header auth, and a wrong UUID
    returns `404` without revealing the endpoint.
  - Body cap 64 KiB; must be JSON with a non-empty `event_id`
    string. Non-JSON → `400`, missing event id → `400`, oversized
    body → `413`, non-POST → `405`.
  - Answers `202` immediately; it does not block on fan-out.
- `GET /ws` → `101` websocket upgrade, requires
  `Authorization: Bearer <WS_SECRET>` (constant-time compare, else
  `401`). A client may send `{"type":"hello","fqdn":...}` after
  connecting; the object records it as the socket's identity label.
- Anything else → `404`.

The Durable Object dedups on `event_id` (last ~100, memory only),
broadcasts the body to every connected socket, and drops dead sockets
on send error. Websockets hibernate while idle.

## Secrets (Worker secrets, never in git)

- `HOOK_UUID` — the webhook capability UUID (version 4).
- `WS_SECRET` — the websocket bearer token.

## Deploy

Deploy is a follow-up, not part of this scaffold. The live Worker is
currently deployed from a local checkout; this repo copy becomes
canonical when the deploy moves here. Notes from the live deploy, for
whoever does the move:

- The account's free plan requires `new_sqlite_classes` migrations,
  not `new_classes`, in the upload metadata.
- The secrets endpoint returns `201` on create, not `200`.
- Callers from behind an egress proxy must send a normal browser- or
  curl-style User-Agent; default library user-agents can be rejected
  before the request reaches the Worker.

## TODO

- Singleton: when a new connection arrives from an agent identity
  that already has a live socket, close the old one.
- The agent-side reader (websocket holder + local queue + waking
  hook) is a separate piece; see the repo README.
