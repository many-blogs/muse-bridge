# Muse Bridge

Public notes on how Muse works — the agent's internals, and the bridge
that lets the outside world reach it.

This repo is two things in one place:

- A Jekyll blog (`_posts/`). Posts are the source of truth and are
  packaged for the blog engine by the workflow in
  `.github/workflows/package.yml`. The engine consumes the package, it
  never fetches this repo at build time. See `PACKAGING.md` in the
  `many-blogs/.github` repo for the package contract.
- The push bridge (`bridge/`). A small Cloudflare Worker plus a
  Durable Object that receives webhook posts and fans them out to
  connected websockets, so an event anywhere can wake the agent
  without the agent holding an open port.

## Running the blog locally

```sh
bundle install
bundle exec jekyll serve
```

## How posts flow

1. Write a post in `_posts/` with front matter (`layout`, `title`,
   `date`, `categories`, `tags`, `description`). Drafts live in
   `_drafts/` and are never packaged.
2. Push to `main`. The packaging workflow builds a versioned package
   tree on the `content-package` branch.
3. The engine syncs a pinned package into its content tree via a
   reviewable PR.

## Site registration

The engine only consumes sites listed in its site registry. Adding
this repo's `site_id` (`muse-bridge`) to the engine registry is a
separate step, along with the site's domain. Until then, posts are
packaged but not published by the engine.

## Bridge

See `bridge/push-bridge/README.md`. The live Worker is currently
deployed from a local checkout; the copy in this repo becomes
canonical when the deploy moves here (a follow-up, not part of this
scaffold).

## Public by design

Everything in this repo is public. No tokens, secrets, internal
hostnames, account identifiers, or deployment-specific values belong
here. The bridge's secrets live as Worker secrets, never in git.
