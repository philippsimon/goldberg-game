# GitHub Pages test site

- Status: Accepted (workflow); publishing pending owner action
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-033
- Related plan: [Delivery](../plans/README.md)
- Approval evidence: Owner request in the project thread on 2026-12-12: add
  a GitHub Action script that creates a static GitHub webpage of the project
  to test it in the browser.
- Supersedes / superseded by: None

## Context

The game is a static Vite build with no server part, so it can be tested
from any static host. The owner asked for a GitHub Actions workflow that
publishes it on GitHub Pages. Nothing has been pushed; the repository's
remote is GitHub.

## Options

1. **GitHub Pages via the official Pages actions (chosen).** No extra
   service or account; builds from the repository; the address is
   `https://<owner>.github.io/<repo>/`. The site is public to anyone with
   the address on most plans, even for a private repository.
2. **Commit `dist/` to a `gh-pages` branch.** Older pattern, mixes build
   output into history; rejected.
3. **Third-party static hosts (Netlify, Cloudflare Pages, Vercel).** Need
   another account and data processor; rejected without a demonstrated need.
4. **Local only (`npm run preview`).** No publishing at all; remains
   available for anyone who should not see a public page.

## Proposed decision and rationale

Use one workflow with the official `actions/configure-pages`,
`actions/upload-pages-artifact` and `actions/deploy-pages` actions. It runs
all repository checks before building, so a broken commit is not deployed.
The build uses a relative base (`--base=./`) so the same output works on
any subfolder.

## Consequences

- Publishing starts only when the owner pushes to `main` and selects
  "GitHub Actions" under Settings → Pages. Agents do not push.
- The published page would show the school's name and the current map
  model. AGENTS.md forbids precise sensitive layouts and assumes no
  school authorization, so the owner should confirm that both may be
  public before the first push (or keep the repository and Pages
  restricted where the plan allows).
- The page collects no data and has no accounts.
- Reversible: disable Pages or delete the workflow.

## Verification and review

- Verified locally: checks pass and a `--base=./` build runs from a
  subfolder. The workflow itself has not run on GitHub yet.

## Open questions

- May the current map and the school's name be public? (Owner)
