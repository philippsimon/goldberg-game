# Goldberg multiplayer product requirements document

Status: Draft
Owner: Project owner (decisions); planning by the coordinator
Last updated: 2026-12-12

Template: the owner chose the
[Plannotator PRD template](https://docs.plannotator.ai/templates/product-requirements-document)
on 2026-12-12. Sections that do not help a decision yet are kept short.

## Answer

Turn the single-player Goldberg walkabout into a small multiplayer game
in which a private group of young players walk, build and break bricks
together in the same toy-brick Goldberg, each as an animated teddy
character ([REQ-056](../requirements/REQ-056.md)). Characters and the
camera behind them come first because they work alone too; the server
part waits for the owner's hosting and safety decisions.

## Problem and evidence

- Today each player is alone in their own copy of the world; changes are
  lost when the page closes.
- The owner asked for a multiplayer game with characters on 2026-12-12
  ([REQ-058](../requirements/REQ-058.md)).
- Players are young and possibly minors ([REQ-004](../requirements/REQ-004.md)),
  so safety and data rules shape every feature
  ([REQ-008](../requirements/REQ-008.md)).

## Goals

- G1: Players of one private group see each other's characters move in
  real time in the same world.
- G2: Bricks one player builds or breaks appear for everyone in the group.
- G3: Joining needs no personal data: a pseudonymous character, no real
  names, no accounts for children (proposed).
- G4: It runs on the modern tablets of the device scope.

## Non-goals

- Public matchmaking, public servers or discovery of other groups.
- Free text or voice chat (unapproved; safer alternatives below).
- Accounts, profiles, friend lists, payments.
- Minecraft export (dropped on 2026-12-12).

## Users and journeys

### UJ-1 Host starts a session

- User: an adult group leader (proposed: only adults create sessions).
- Entry: opens the game and chooses "Neue Gruppe / new group".
- Action: gets a short invitation code or link that expires.
- Outcome: a private session of the Goldberg world exists.
- Failure: the server is unreachable; the game offers single-player.

### UJ-2 Player joins

- User: a young player.
- Entry: opens the invitation link or types the code.
- Action: picks a teddy colour and a generated nickname (no free text).
- Outcome: appears in the world and sees the others.
- Failure: expired or wrong code; a friendly message, no details leaked.

### UJ-3 Building together

- User: any player in the session.
- Entry: walks to a place, possibly in the camera behind the character.
- Action: places or breaks pieces.
- Outcome: everyone sees the change within a moment.
- Failure: two players change the same brick; the server's order wins.

## Functional requirements

- FR-1: Characters of all players with position, view direction and
  animation state. Acceptance: given two players in a session, when one
  walks, then the other sees the teddy walk within 200 ms (proposed)
  on a normal connection.
- FR-2: Shared edits. Acceptance: given a session, when a player places
  or breaks a piece, then every player sees the same result.
- FR-3: Private sessions with expiring invitation codes. Acceptance:
  given an expired code, when a player uses it, then joining is refused.
- FR-4: Pseudonymous identity. Acceptance: no field accepts free text;
  nicknames come from a fixed word list.
- FR-5: The host can remove a player and end the session.
- FR-6: Safe communication, if any: fixed emotes or quick phrases
  (proposed instead of chat).

## Nonfunctional requirements

- NFR-1 Privacy: no personal data stored; session data deleted when the
  session ends (proposed retention), see REQ-008.
- NFR-2 Performance: other characters add little load; position updates
  about 10 times per second (proposed).
- NFR-3 Security: invitation codes long enough not to be guessed; rate
  limits on joining.
- NFR-4 Accessibility and language: German first, English alongside, a
  language setting later ([REQ-007](../requirements/REQ-007.md)).

## Constraints and dependencies

- Static hosting on GitHub Pages today ([REQ-033](../requirements/REQ-033.md))
  cannot relay players; multiplayer needs a server or a relay service.
- Choosing a server stack, hosting provider, region (GDPR) or paid
  service is an owner decision; legal questions need qualified review.
- Characters (REQ-056) and the camera (REQ-057) do not depend on this.

## Success metrics

- SM-1: A group of 4 to 8 players (proposed) plays 30 minutes without
  desynchronised bricks in a supervised test.
- SM-2: Joining takes under a minute from receiving the code.

## Counter-metrics

- CM-1: Frame rate on tablets must not drop below the single-player level.
- CM-2: No personal data appears in logs or storage.

## Owner decisions (2026-12-12)

- Children create group games for 2 to 8 players themselves and share a
  six-digit code (REQ-059). This replaces UJ-1's adult host proposal.
- No chat, not even emojis (REQ-059); FR-6 is dropped.
- A local WebSocket server for testing (REQ-060,
  [decision](../decisions/multiplayer-local-test-server.md)).
- Built and broken bricks are kept on the server for the round and
  synchronised (REQ-060); a Start button begins the round, single player
  stays (REQ-061).
- Gameplay: water bombs (REQ-062) or snowballs chosen in the menu
  (REQ-063), no lives, snow plates (REQ-064), rounds of 5 to 10 minutes with a hit
  ranking (REQ-065).

## Open questions

- OQ-2 (owner): Hosting for real use: a small Node.js WebSocket server on
  a European host, a managed realtime service, or WebRTC. Budget and
  operator?
- OQ-5 (owner, qualified review): consent, operator obligations and
  GDPR for minors.

## Acceptance criteria

- AC-1: Owner decisions on OQ-1 to OQ-4 recorded as decision records.
- AC-2: A two-player prototype on a test server shows FR-1 and FR-2.
- AC-3: A privacy review of the prototype before any test with children.

## Related work

- Requirements: [REQ-056](../requirements/REQ-056.md),
  [REQ-057](../requirements/REQ-057.md), [REQ-058](../requirements/REQ-058.md),
  [REQ-004](../requirements/REQ-004.md), [REQ-008](../requirements/REQ-008.md)
- Open questions: [Q-002, Q-004, Q-005, Q-007, Q-008](../open-questions.md)
