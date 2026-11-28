# SWARM-019 — Functional Templates and End-to-End Reference Swarms

## Objective

Provide reusable agent and swarm templates that demonstrate the platform's general-purpose capabilities.

Templates must be ordinary serialized configurations using public platform primitives.

Do not introduce domain-specific orchestration logic into the execution engine.

## Agent templates

Provide editable templates for:

- Lead Architect.
- Software Implementer.
- Code Reviewer.
- QA Engineer.
- Internet Researcher.
- Fact Checker.
- Data Analyst.
- Email Writer.
- General Coordinator.
- Custom Blank Agent.

Each template includes documented instructions, input ports, output ports, compatible runtime requirements, tool grants and execution limits.

Do not embed credentials, specific personal details or unrestricted permissions.

## Reference swarm A — Engineering Review Loop

Create a functional swarm containing:

- Human objective input.
- Architect agent.
- Codex implementation agent.
- Independent reviewer or QA agent.
- Bounded revision loop.
- Human approval or final output.

Expected behavior:

1. The architect generates implementation requirements.
2. The implementer receives and executes the requirements.
3. The reviewer examines the implementation.
4. The reviewer generates structured findings.
5. Failed acceptance criteria cause a revision request.
6. The implementation agent resumes its managed session.
7. The process repeats within configured limits.
8. Final output includes code change artifacts and verification evidence.

Use a safe temporary demonstration repository.

## Reference swarm B — Internet Research Team

Create a functional swarm containing:

- Research objective input.
- Internet researcher.
- Fact checker.
- Report writer.
- Final report output.

Expected behavior:

1. Researcher performs authorized web searches.
2. Findings and sources are submitted in structured form.
3. Fact checker examines claims and uncertainties.
4. Unsupported claims cause bounded requests for additional research.
5. Writer produces a cited report.

## Reference swarm C — Research and Email Correspondence

Create a functional swarm containing:

- User objective.
- Researcher.
- Email writer.
- QA or editorial reviewer.
- Human approval.
- Email draft output.
- Optional explicitly configured external email connector.

Expected behavior:

1. The researcher gathers relevant information.
2. The writer creates a structured email draft.
3. The reviewer approves or requests revision.
4. The user reviews the final draft.
5. External sending occurs only when an authorized connector is configured and approval is granted.

A draft-only execution must work without an external email account.

## Reference swarm D — Custom Structured Data Workflow

Demonstrate user-defined JSON Schemas, typed port mapping, deterministic routing, joins and a reusable sub-swarm.

## Demo mode

Provide a deterministic credential-free demonstration for every reference swarm.

Clearly label demo execution as simulated.

Keep real runtime execution separately configurable.

## Acceptance criteria

- All reference swarms can be instantiated from templates.
- Users can edit every template without changing source code.
- All four swarms pass deterministic end-to-end execution tests.
- Engineering and research swarms support actual configured AI runtimes.
- Email drafting works as a real generated artifact.
- Live external delivery is not falsely represented when unavailable.
- Feedback cycles terminate correctly.
- No domain-specific engine code is introduced.
- Documentation explains how to configure and run each example.

Perform opt-in live integration tests where actual credentials and prerequisites are available. Report their status separately.
