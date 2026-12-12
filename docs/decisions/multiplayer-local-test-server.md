# Local WebSocket test server for multiplayer

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-058, REQ-059, REQ-060
- Related plan: [multiplayer PRD](../plans/multiplayer-prd.md)
- Approval evidence: owner message in the project thread on 2026-12-12:
  "zum testen lokalen websocket server nutzen."
- Supersedes / superseded by: None

## Context

Multiplayer needs a relay between players; GitHub Pages only serves
files. The owner chose a local WebSocket server for testing. Hosting for
real use stays open.

## Options

1. A small server with Node's built-in `http` module and a minimal
   WebSocket implementation (text frames only), no new package.
2. The `ws` package from npm (a new dependency and download).
3. A managed realtime service (account, cost, data processor).

## Decision and rationale

Option 1: it needs no download, no account and no service, keeps all data
in memory on the developer's computer, and is enough for a few local
players. The protocol is plain JSON so the server can later move to a
host or to option 2 without changing the game.

## Consequences

- Only for testing on one computer or a local network; no TLS, no
  public hosting, no persistence.
- The minimal WebSocket code handles only what browsers send for this
  game (masked text frames, ping/close); it is not a general library.
- Before any public test: hosting, TLS, rate limits, code lifetime and a
  privacy review (REQ-008, PRD OQ-2, OQ-5).

## Verification and review

Unit tests for the game state and the frame codec; a manual test with
two browser tabs.

## Open questions

- Hosting and operator for real use (owner).
