# Contributing to Lumenize

Thank you for your interest in contributing to Lumenize! This document provides guidelines and instructions for developers.

## Getting Started

### Prerequisites
- Node.js >= 18
- npm (not pnpm or yarn)
- Git

### Initial Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/lumenize/lumenize.git
   cd lumenize
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```
   This automatically runs the `prepare` script to set executable permissions on scripts.

3. **Verify everything works**
   ```bash
   npm test
   ```
   This runs all package tests and validates documentation examples.

## Development Workflow

### AI-Assisted Development

Lumenize is designed for AI-assisted development with Claude Code or similar AI pair-programming tools. The repository includes structured rules and skills to guide AI assistants:

- **`.claude/rules/`** - Project rules for coding standards, patterns, and workflows (auto-loaded; domain rules are path-scoped so they apply only to matching files). `CLAUDE.md` indexes them.
- **`.claude/skills/`** - Reusable multi-step commands, e.g. `/task-management` (choose docs-first vs task-file-first workflow).

**Key Principle:** For user-facing features, use the **docs-first workflow** - design the API in documentation before writing code. Run `/task-management` for details.

### Project Structure

This is an npm workspaces monorepo with three publishable packages:
- `@lumenize/rpc` - RPC system for Durable Objects
- `@lumenize/testing` - Testing utilities for DOs
- `@lumenize/routing` - Utility functions

### Running Tests

```bash
# Run all tests (packages + doc-tests)
npm test

# Run only package tests
npm run test:code

# Check doc examples against their tests, then run the legacy doc-test
# suites (advisory)
npm run test:doc

# Run tests for a specific package
cd packages/rpc && npm test

# Run tests with coverage
cd packages/rpc && npm run coverage
```

### Type Checking

```bash
# Type check all publishable packages
npm run type-check

# Type check a specific package
cd packages/rpc && npm run type-check
```

### Making Changes

1. **Create a feature branch**
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. **Make your changes**
   - Write tests for new functionality
   - Ensure tests pass: `npm test`
   - Follow existing code style
   - Update docs in /website/docs if needed

3. **Commit your changes**
   ```bash
   git add .
   git commit -m "describe your changes"
   ```

4. **Push and create a Pull Request**
   ```bash
   git push origin feature/your-feature-name
   ```

## Coding Standards

### TypeScript Style
- Never use `private` keyword - use JavaScript `#` prefix for private fields
- Use TypeScript `interface`/`type` definitions as the single source of truth — no second schema language (no Zod, TypeBox, or JSON Schema)
- For runtime validation at wire/persistence boundaries (e.g. Resources over the wire), validate against those same TS types with `@lumenize/ts-runtime-parser-validator`

### Testing
- Aim for high branch coverage (80%+)
- Favor integration tests over unit tests
- When writing unit tests use minimal mocking and be careful the mocks don't just give you the answer you want to hear
- Each package has a `test/` directory with `.test.ts` files

### Documentation
- All user-facing docs go in `/website/docs/` as hand-written `.md` files (`.mdx` only with human approval)
- Be sure to update `sidebars.ts` when you add or remove a doc file. We have Docusaurus set to not auto-populate the sidebar
- Package README.md files should be minimal with link to docs
- Use `@check-example` annotations to link code blocks to passing tests in `test/for-docs/`
- Run `npm run check-examples` from `/website` to validate
- Some older pages carry `frozen: <date>` frontmatter: their examples came from tests that no longer run, and the checker skips them. Don't freeze a new page

## Development Scripts

```bash
# Testing
npm test              # Run all tests
npm run test:code     # Package tests only
npm run test:doc      # Doc example checker + legacy doc-test suites

# Maintenance
npm run clean         # Remove build artifacts
npm run clean:all     # Full reset (reinstall everything)

# Release (maintainers only)
npm run release:dry-run  # Test release without publishing
npm run release          # Full release to npm
```

## Release Process (Maintainers Only)

We use Lerna for synchronized versioning and publishing.

1. **Ensure clean working directory**
   ```bash
   git status  # Should be clean
   ```

2. **Run dry-run to test**
   ```bash
   npm run release:dry-run
   ```

3. **Execute release**
   ```bash
   npm run release
   ```
   
   The script will:
   - Run all tests
   - Build packages
   - Prompt for version bump (patch/minor/major/custom)
   - Publish to npm
   - Create git tags
   - Restore dev mode
   - Commit and push changes

See [RELEASE.md](./RELEASE.md) for detailed release documentation.

## Need Help?

- Open an issue for bugs or feature requests
- Check existing issues before creating new ones
- Be respectful and constructive in discussions

## License

By contributing, you agree that your contributions will be licensed under the MIT License (for open-source packages) or BUSL-1.1 / Business Source License (for restricted packages), as appropriate.
