# Development workflow

## Standing user authorization

On 2026-11-28 the user requested that requirements and prompts be saved logically
in the repository, that changes be pushed frequently to GitHub using a branch,
then merged into main with the old branch removed, and that subagents be used
where applicable to avoid repeatedly loading all project context.

This authorizes routine commits, branch pushes, merges of verified work, and
deletion of those merged branches in `ops-stevend/agent-studio`. It does not
authorize discarding user changes, rewriting published history, bypassing branch
protections, or publishing secrets. This later instruction supplies the push
authorization required by the original master instructions.

## GitHub checkpoints

1. Inspect local status and remote history; preserve unrelated work.
2. Create a focused branch from current `main` for the milestone or bounded fix.
3. Commit and push meaningful checkpoints during sustained work, including useful
   documentation or handoffs. Keep unfinished work on its branch with accurate status.
4. Before merging, review the complete change and run applicable checks. Record
   limitations and independent review outcomes accurately.
5. Open a pull request with concrete changes and verification evidence. Merge
   completed, verified work into `main`, subject to required repository checks.
6. Synchronize local `main`, verify the remote merge, and delete the merged local
   and remote feature branches. Do not delete unmerged work.

An empty repository needs a root commit on `main` before a pull request can target
it. Bootstrap only that baseline directly; subsequent work follows the branch and
merge workflow. Record this one-time exception in the handoff.

## Delegation and durable context

- Read `AGENTS.md`, `docs/IMPLEMENTATION_STATUS.md`, and the current full
  specification first. Load additional documentation and code as needed.
- Delegate separable tasks with explicit objectives, relevant file paths, acceptance
  criteria, and file ownership. Prefer a fresh context with focused references for
  routine work. Supply original source context when saving specifications that
  have not yet been persisted.
- Avoid concurrent edits to the same files. Subagents report changed files, tests,
  evidence, unresolved decisions, and blockers. The lead integrates and verifies.
- Use independent review after major milestones with the saved review prompt.
  Save findings and remediation evidence under `docs/reviews/` with milestone IDs.
- Update `docs/IMPLEMENTATION_STATUS.md` at each milestone and before handing off.
  Include the active branch/PR, exact verification results, unresolved issues, and
  the next bounded action. Keep accepted and implemented counts distinct.
- Save requirements under `docs/specs/`, reusable prompts under `docs/prompts/`,
  and architectural decisions under `docs/adr/`. Conversation history is not the
  authoritative project memory.

Continue respecting the one-milestone boundary in SWARM-000 unless explicitly
authorized to proceed further.
