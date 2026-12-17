# Development

Use a repository checkout and Node.js 20 or newer. Runtime preparation tests also require Python 3 with `venv` support. The CLI currently uses Linux-specific file-descriptor checks and Unix sockets; local test and deployment environments should support those facilities.

## Build and checks

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run test:coverage
npm run test:integration
npm run build
```

`build` cleans `dist/`, compiles TypeScript and makes the CLI executable. `prepack` runs the build before npm packaging. The `files` list in `package.json` includes JavaScript, source maps and type declarations from `dist/` and names each distributed example, skill file and document individually.

When adding or renaming a public guide or template, update `files` and check the package contents with `npm pack --dry-run`. Keep credentials and site-specific settings outside the listed files. Git ignore rules alone do not prevent npm from packaging a file.

For a documentation change, check relative links, command/variable coverage, skill frontmatter and package contents. Application tests are needed when behavior changes; avoid tests that merely assert documentation wording.

## Test layers

| Location | Coverage |
|---|---|
| `tests/commands/`, `tests/parser/` | CLI shapes, responses and Slurm parsing |
| `tests/config/`, `tests/policy/` | Environment/policy loading, limits, paths and aliases |
| `tests/transport/`, `tests/session/` | SSH and transfer behavior, session protocol, worker process and sockets |
| `tests/component/` | Clients and runners using typed test transports |
| `tests/runtime/`, `tests/slurm/`, `tests/discovery/` | Runtime helpers, batch runner and inventory |
| `tests/integration/` | Packaged CLI subprocesses over an isolated SSH/SFTP server |

Default Vitest runs exclude `tests/integration/`. Integration tests build the package, create temporary host/client keys, start an unprivileged SSH server on a random local port, and provide fake Slurm executables with a real SFTP subsystem. They exercise CLI lifecycle, persistent/manual sessions, runtime preparation, transfers, audit and failures without a live cluster.

Security-focused cases cover traversal, unsafe paths and links, injected arguments, ownership, bounded output, malformed data, policy denials and uncertain connection failures.

## Coverage

`vitest.config.ts` defines coverage thresholds. Current project-wide minima are 65% statements, 50% branches, 65% functions and 50% lines. The same minima also apply separately to policy, session, Slurm and transport areas.

Reports are generated in `coverage/`; `coverage/index.html` provides the local HTML report, and Cobertura is available for CI. Keep this description aligned with the configuration when thresholds change.

## GitLab CI

`.gitlab-ci.yml` runs on branches, tags and merge requests using Node.js 22. The coverage and integration jobs install `python3` and `python3-venv` before running tests. Lint, typecheck, coverage tests and integration tests are separate test-stage jobs. Packaging depends on all four.

The package job builds, checks the executable and version, and produces an npm tarball. `dist/`, package tarballs and test coverage artifacts are retained for seven days. The coverage job publishes the Cobertura report.

Pages deployment runs after packaging on the default branch.

## Diagram Pages

`scripts/build-archify-pages.mjs` reads `.archify/**/candidate.json`, verifies each declared HTML output remains under `.archify/`, and publishes an index and rendered diagrams under `public/`.

Repository URL and revision placeholders are replaced at build time. GitLab supplies `CI_PROJECT_URL` and `CI_COMMIT_SHA`. The script also accepts GitHub's `GITHUB_REPOSITORY`, `GITHUB_SERVER_URL` and `GITHUB_SHA`; a GitHub workflow is not included in this checkout.

For a local build:

```bash
ARCHIFY_REPOSITORY_URL=https://github.com/OWNER/REPOSITORY \
ARCHIFY_REPOSITORY_PROVIDER=github \
ARCHIFY_REPOSITORY_REVISION=$(git rev-parse HEAD) \
npm run build:pages
```

The script replaces generated `public/` on each run. When moving a document cited by a diagram, update both its candidate source references and embedded HTML evidence so published source links remain accurate.

## Change workflow

Define public CLI/JSON behavior and policy limits first. Preserve typed remote calls, ownership, containment and byte/time bounds. Add tests for the affected meaningful behavior, update operation references for user-visible changes, and update the relevant implementation document for mechanism changes.

Keep `package.json` and the CLI version aligned for releases. Install pinned versions during trusted environment bootstrap; runtime agents invoke the installed executable.
