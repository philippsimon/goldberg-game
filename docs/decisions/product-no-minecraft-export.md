# No Minecraft Bedrock export

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-013, REQ-017, REQ-018 (rejected)
- Related plan: [product evaluation](../plans/product.md)
- Approval evidence: owner message in the project thread on 2026-12-12:
  "Minecraft-Export: nicht mehr nötig. es soll bei Lego bleiben."
- Supersedes / superseded by: supersedes the export planning of
  [the Bedrock subset](product-bedrock-subset.md) and
  [the Bedrock version](product-bedrock-version.md) decisions

## Context

Export-only Bedrock LevelDB worlds were planned but never implemented. The
game has since moved to a toy-brick world with real slope pieces and Duplo
surroundings, which a Minecraft block palette could not represent well.

## Options

1. Keep planning the export (open packaging, version and palette questions).
2. Drop the export and stay with toy bricks.

## Decision and rationale

Option 2, decided by the owner. It removes an unimplemented dependency and
its open questions (Q-010 to Q-013).

## Consequences

REQ-013, REQ-017 and REQ-018 are rejected. No export code exists, so
nothing is removed from the game. Reconsider only on a new owner request.

## Verification and review

Requirements index regenerated; no game behaviour changes.

## Open questions

None.
