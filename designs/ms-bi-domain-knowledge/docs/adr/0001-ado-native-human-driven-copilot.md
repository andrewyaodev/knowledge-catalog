# 0001 — ADO-native repo, human-driven Copilot (not the autonomous coding agent)

**Status:** accepted

The OKF knowledge bundle lives in **Azure DevOps Repos**, and knowledge is
maintained by **human-driven GitHub Copilot** (VS Code / Copilot CLI): a person
tells Copilot to ingest a Raw Source, Copilot edits the bundle and opens an ADO
pull request for review. We deliberately do **not** use Copilot's autonomous
coding agent, because that agent is GitHub-native and cannot operate on Azure
DevOps Repos.

## Considered Options

- **A (chosen) — ADO repo + human-driven Copilot.** Everything stays in ADO
  (Repos, Boards, Pipelines, Wiki). Aligns with the decision that Raw Source
  ingestion is manual/human-curated in v1. Cost: every ingest and every lint
  pass needs a human to drive Copilot — there is no unattended maintenance.
- **B — GitHub repo + autonomous Copilot coding agent.** Unattended "assign an
  issue → agent opens a PR" maintenance, closest to Karpathy's self-maintaining
  wiki. Rejected for v1 because it splits the knowledge repo from ADO (where the
  team's BI code, boards, and pipelines live), creating a cross-host seam.
- **C — ADO repo + agentic Copilot CLI headless in an ADO Pipeline.** Keeps
  everything in ADO *and* gets unattended automation. Rejected for v1 as the
  most custom/newest path; kept explicitly on the table as the natural
  automation upgrade from A.

## Consequences

- "GitHub Copilot" in this design means the **IDE/CLI assistant a human drives**,
  not the autonomous agent. Documentation and onboarding must say this plainly to
  avoid the common assumption.
- Because maintenance is human-triggered, **the knowledge base has no built-in
  forcing function against rot.** A separate mechanism (PR policy, Definition of
  Done, scheduled lint) is required — see forthcoming decisions.
- Path C is the pre-agreed evolution if manual maintenance proves unsustainable;
  moving to B would be a migration, not an upgrade.
