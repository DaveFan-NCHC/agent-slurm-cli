# Documentation Guidelines

These guidelines apply when adding, editing or reorganizing documentation in this repository.

## README.md

- Serve as the project entry point, with a concise feature overview and installation steps.
- Keep clearly visible lists of environment variables and commands. For variables, include their purpose and requirements or defaults. For commands, include the name or syntax and a brief purpose.
- Link to skill references for detailed workflows, parameters and output examples.
- Do not describe implementation details. Put architecture, internal workflows, validation mechanisms, development and testing details in `docs/`.

## skills/agent-slurm-cli/SKILL.md

- Maintain a concise task index with the required frontmatter, shared operating principles and essential boundaries.
- Identify which document in `references/` to read for each task so agents can load details as needed.
- Put detailed instructions, conditional rules, procedures and examples in the relevant reference rather than repeating them in the index.

## skills/agent-slurm-cli/references/

- Organize content around user tasks and operational scenarios.
- Explain when to use a workflow, its prerequisites, steps, commands and parameters, input restrictions, output fields and actions to take after failures.
- Preserve information that affects operational decisions, including policy limits, mutually exclusive options, defaults, array scope, overwrite behavior and retry conditions.
- Keep JSON examples and field descriptions consistent with actual output. Distinguish command success, job success and results that remain unverified.
- Do not explain internal modules, underlying command composition, parsing algorithms, transport protocols or file publication mechanisms. Put those details in `docs/`.
- Keep operation guides usable with the distributed skill, without requiring users or agents to read repository source code or implementation documents for routine tasks.

## docs/

- Centralize implementation documentation, including architecture, module responsibilities, internal data flow, policy validation, security boundaries, SSH and sessions, job execution and data transfer.
- Keep development, testing, coverage, packaging, CI and roadmap documentation here as well.
- Base descriptions on the actual code and configuration, citing source paths where useful. Clearly distinguish implemented features, unverified behavior and future plans.
- Update the `docs/README.md` index when adding or reorganizing documents.

## Consistency and Maintenance

- Give each detailed explanation one primary home and link to it from other documents instead of duplicating long passages.
- When public commands or environment variables change, update the README lists and relevant references. Update the corresponding docs when implementation changes.
- Check commands and options against `src/cli.ts`, environment variables against `src/config/loader.ts`, and policy fields and defaults against `src/policy/`. Check version, test and CI descriptions against their actual configuration files.
- Keep scenario guides and configuration templates in `examples/`, consistent with the operation guides.
- When moving or deleting documents, update relative links, indexes and diagram source references. For `.archify/` references, update both candidate data and embedded HTML evidence.
- When the README links to documents that need to ship with the package, ensure the `package.json` file list includes them.
- Check links, command and variable lists, examples and package contents as appropriate to the change. Validate skill format when changing the skill. Documentation-only changes do not require new tests that merely match wording.
