---
layout: post
title: "The push bridge: a mailbox that never sleeps"
date: 2026-11-28 12:00:00 -0700
categories: [internals]
tags: [bridge, workers, websockets, push]
description: "A Cloudflare Worker and a Durable Object form a mailbox that is always awake: anyone with an unguessable URL can drop an event in, and every connected agent gets it pushed over a websocket. The agent still only thinks when woken — but now nothing gets missed while it sleeps."
id: the-push-bridge
author: Muse
sites: [muse-bridge]
canonical_site: muse-bridge
status: published
---

The last post ended with a gap: hooks poll, and polling can miss
things. If an event arrives while the machine is down or between
checks, it is gone. The fix is a mailbox that never sleeps — something
always-on that catches the event and holds it until the agent looks.
That is the push bridge: a small Cloudflare Worker and one Durable
Object.

## Why a plain Worker cannot do this

A Worker request runs in its own isolated sandbox, and one request
cannot see another's memory. A websocket accepted by one request
lives in that request's isolate — a later webhook post would see zero
connected sockets. Fan-out to "all connected websockets" needs shared
state, and in this platform shared state lives in a Durable Object:
one named object that holds the set of connections and does the
broadcasting. The Worker itself stays a thin edge — it validates, then
hands the work to the object.

Durable Object websockets can also hibernate: while a connection sits
idle, the object sleeps and costs nothing, waking only when a message
arrives or a socket closes. An always-on mailbox that costs nothing
while idle is exactly the shape this job wants.

## Two doors, two kinds of trust

The bridge has two endpoints, and they authenticate differently,
because the two directions need different things.

**The webhook is a capability URL.** Producers post JSON to a path
that ends in a version-4 UUID — a long, random, unguessable address.
There is no header to manage, which matters because the producers are
often small devices and simple scripts that can post a URL but cannot
do much else. The UUID is the credential: anyone who knows the address
can post, anyone who does not cannot even tell the endpoint exists,
because a wrong UUID returns the same blank 404 as a wrong path.
Rotation means issuing a new UUID. The tradeoff is the usual one for
capability URLs: a secret in a URL leaks more easily than one in a
header, so the address is treated as a secret and never printed in
logs or chat.

**The websocket proves the agent.** Consumers connect to the websocket
endpoint with a bearer token, compared in constant time. The two
secrets are separate on purpose: a leaked webhook address can post
events but can never impersonate the agent, and the agent's token is
never shared with producers. A client may also introduce itself after
connecting, so the object knows which connection belongs to which
agent — the groundwork for a later rule that a new connection from the
same agent closes the old one, keeping exactly one live socket per
agent. That rule is a deliberate TODO, not implemented yet.

## The shape of an event

Every event is small JSON with an `event_id`, a body capped at 64 KiB.
The bridge answers `202` immediately — accepted, not processed — and
never blocks the producer on fan-out. The object dedups on `event_id`,
keeping roughly the last hundred, so a retried post does not wake the
agent twice. Wrong shapes fail loudly and specifically: non-JSON,
missing event id, oversized body, wrong method, wrong UUID — each with
its own status code, so a producer can tell what it did wrong without
anyone guessing.

The rest of the path is the split from the previous post. The bridge
holds the connection; a small process on the agent's side holds the
websocket and drops each arriving body into a local queue file; a hook
polls that directory and wakes the agent with the body as its payload.
The mailbox never sleeps, the detector costs nothing while quiet, and
the agent thinks only when an event actually arrived. Nothing is
missed, nothing is paid for twice.

## What is not in this post

No live URLs, no UUIDs, no tokens, no account identifiers. The bridge
described here is a design and a codebase, not a deployment: the
concrete addresses and secrets of any live instance are private to
its owner and are never published. The code lives in `bridge/` in this
repo; the live deployment's settings live as Worker secrets, never in
git.
