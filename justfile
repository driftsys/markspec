[private]
default:
    @just --list

# Type-check, lint, and test all packages
check: lint test
    deno check packages/markspec/main.ts packages/markspec/core/mod.ts packages/markspec/lsp/server.ts packages/markspec/mcp/server.ts packages/markspec/desk/server.ts

# Fast gates for the pre-push hook; set MARKSPEC_FULL_PREPUSH=1 for the full check
pre-push:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ "${MARKSPEC_FULL_PREPUSH:-}" = "1" ]; then
        just check
        exit 0
    fi
    deno lint
    deno fmt --check
    prim fmt --check .
    deno check packages/markspec/main.ts packages/markspec/core/mod.ts packages/markspec/lsp/server.ts packages/markspec/mcp/server.ts packages/markspec/desk/server.ts

# Run tests
test:
    deno test --allow-read --allow-write --allow-run --allow-env --allow-ffi --allow-net

# Lint (Deno + prim format check + prim Markdown lint + skills gate +
# diagnostic docs gate)
lint:
    deno lint
    prim fmt --check .
    prim lint .
    scripts/check_skills.sh
    scripts/check_diagnostic_docs.sh

# Check then compile the CLI binary
build: check compile

# Format (Deno for TypeScript, prim for Markdown/JSON/YAML/TOML)
fmt:
    deno fmt
    prim fmt .

# Check that markspec fmt and prim fmt give the same Markdown output (#984)
fmt-parity:
    scripts/check_fmt_parity.sh

# Regenerate theme files from spec tokens
tokens:
    deno run --allow-read --allow-write scripts/gen_theme.ts

# Regenerate the SP1 AST fidelity matrix catalogue
ast-fidelity-matrix:
    deno run --allow-read --allow-write scripts/gen_ast_fidelity_matrix.ts

# Regenerate PlantUML diagrams and fix aspect ratio (requires plantuml)
diagrams:
    find docs -name "*.puml" -exec plantuml -tsvg {} \;
    find docs -name "*.svg" -exec sed -i '' 's/preserveAspectRatio="none"/preserveAspectRatio="xMidYMid meet"/g' {} \;
    find docs -name "*.svg" -exec perl -i -0pe 's/\s+width="100%"//g' {} \;

# Build spec and guide books (requires mdbook)
book: tokens
    mdbook build docs/spec/language
    mdbook build docs/spec/typography
    mdbook build docs/spec/model
    mdbook build docs/guide
    typst compile --font-path packages/markspec-typst/fonts docs/cheatsheet/markspec-cheatsheet.typ _site/markspec-cheatsheet.pdf
    # Load-bearing for all 4 mdBook books, not just the landing page: mdBook
    # never copies additional-css — each book.toml's additional-css instead
    # links out via a relative ../ path to this one shared file. Do not
    # remove without updating every book's stylesheet link (see ADR-033).
    mkdir -p _site/theme && cp theme/markspec.css _site/theme/markspec.css
    cp docs/index.html _site/index.html

# Serve a book locally with live reload (default: spec/language)
book-dev book="spec/language":
    mdbook serve docs/{{book}} --open

# Bump version, update changelog, commit, and tag. git-std 0.12 refuses to
# bump when the checkout has uncommitted changes or untracked files that are
# not ignored; `git std bump --dry-run` still works in such a checkout.
bump:
    git std bump

# Build npm package via dnt
build-npm:
    deno run -A scripts/build_npm.ts

# Publish to JSR and npm
publish: build
    deno publish
    just build-npm
    cd npm && npm publish --access public

# Compile the CLI binary for the current platform
compile:
    deno run --allow-read --allow-write --allow-run --allow-env \
        scripts/compile_binary.ts \
        --output dist/markspec

# Bump, push tag, and publish (full local release flow)
release: bump
    git push --follow-tags
    just publish

# Fetch tree-sitter WASM grammars
fetch-grammars:
    deno task fetch-grammars

# Remove build artifacts
clean:
    rm -rf node_modules _site npm markspec
