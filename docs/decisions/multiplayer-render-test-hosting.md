# Render free plan for the multiplayer test server

- Status: Accepted
- Date: 2026-12-13
- Owner: Project owner
- Related requirements: REQ-084, REQ-060
- Related plan: [multiplayer PRD](../plans/multiplayer-prd.md)
- Approval evidence: owner messages in the project thread on 2026-12-13,
  asking for a public WebSocket server for multiplayer tests, then
  choosing Render among the free hosts ("dann über render. ich melde
  mich dort an").
- Supersedes / superseded by: Extends
  [Local WebSocket test server](multiplayer-local-test-server.md)

## Context

Group games (REQ-059) so far need the test server on the developer's
computer in the same network. The owner wants to test over the
internet with the GitHub Pages copy (REQ-033), which is served over
https, so the server must be reachable over `wss://`. A generic public
WebSocket relay cannot run the room logic and would pass children's game
data through an unknown service, so the game's own server is hosted.

Free hosts compared on 2026-12-13 (web search; terms change often):
Render (free web service, no card, sleeps after 15 minutes idle, about
a minute to wake), Railway (one-time trial credit), Fly.io (little or no
free plan for new users), Cloudflare Workers with Durable Objects (needs
a rewrite), Koyeb (free plan cut back), Deno Deploy (shutting down after
joining Cloudflare), or an own computer with a tunnel.

## Options

1. Render free web service running `npm run server` unchanged
   (chosen).
2. Quick tunnel from the developer's computer (no account, only while
   the computer runs).
3. Cloudflare Workers with Durable Objects (rewrite of the server).

## Decision and rationale

The owner chose Render and creates the account. The repository carries
a `render.yaml` blueprint (free plan, Frankfurt region if offered),
the server takes its port from the platform and accepts WebSocket
connections only from allowed page origins (`ALLOWED_ORIGINS`). The
Pages build takes the server address from the repository variable
`GAME_SERVER` (must start with `wss://`), so the address can change
without a code change.

## Consequences

- The first player after a quiet time waits up to about a minute while
  the server wakes; the game says so.
- Rooms live in memory and are lost when the server sleeps or restarts.
- Nothing about players is logged by the game server; the platform keeps
  its own request logs. Render is a data processor outside the project:
  privacy and child safety for real use (GDPR, consent, operator duties)
  still need review by qualified people before anything beyond tests.
- Server changes on `main` redeploy the service through its deploy
  hook (REQ-093, owner request 2026-12-15); the hook URL is a secret
  kept outside the repository.
- Reversible: delete the Render service and the `GAME_SERVER` variable.

## Verification and review

- Local: the origin check lets the Pages origin in and refuses others
  (checked 2026-12-13 with curl: 101 and 403).
- After the owner's deployment: a group game between two devices over
  the Pages copy.

## Open questions

- Whether the free plan offers the Frankfurt region (owner, at sign-up).
- Hosting and legal review for real use beyond tests (owner).
