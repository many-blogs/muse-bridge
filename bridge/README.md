# Bridge

The bridge is the always-on half of the orchestrator: an external
mailbox that catches events and pushes them to the agent, so nothing
is missed while the agent's machine is down or between checks.

## Layout

- `push-bridge/` — the Cloudflare Worker + Durable Object. The
  canonical implementation. See its README.

## The shape

```
producer --POST /hook/<uuid>--> Worker edge --broadcast--> Durable Object --websocket--> agent-side bridge
```

The agent side (a small process holding the websocket, a local queue
file, and a hook that polls the queue and wakes the agent) is not in
this repo yet. It is the follow-up to the Worker: the Worker is the
mailbox, the agent side is the reader.

## Trust

Two secrets, kept separate: the webhook's capability URL and the
websocket's bearer token. Both live as Worker secrets, never in git,
never in chat, never in logs.
