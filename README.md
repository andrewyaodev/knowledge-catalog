# Governed BI Knowledge

This repository contains the Microsoft COE governed business-intelligence
knowledge solution. Domain experts author business knowledge as reviewed
Markdown in Azure DevOps Git. The build validates the complete knowledge bundle
and publishes two read-only projections:

- a clean Azure DevOps Wiki for people; and
- a normalized catalog served through a domain-aware MCP router.

## Repository structure

```text
designs/ms-bi-domain-knowledge/   Architecture context, evaluation, and ADRs
docs/superpowers/specs/           Approved target architecture
docs/superpowers/plans/           Implementation plan and acceptance coverage
toolbox/bi-knowledge/             Executable validator, builder, router, and tests
```

## Start here

1. Read the
   [target architecture](docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md).
2. Review the [implementation and operating guide](toolbox/bi-knowledge/README.md).
3. Install and verify the implementation:

   ```powershell
   Set-Location toolbox\bi-knowledge
   npm ci
   npm run check
   npm run build
   ```

The authoritative business content belongs in the separate Business Domain
Knowledge repository under `domains/<domain-slug>/`. This repository contains
the contracts and tooling that govern, project, and retrieve that content.

## License

See [LICENSE.md](LICENSE.md).
