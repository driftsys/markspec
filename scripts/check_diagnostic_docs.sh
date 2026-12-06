#!/usr/bin/env bash
# Compare the MSL- codes the source creates (scripts/list_created_codes.sh)
# with the diagnostic-code documentation. Prints a warning for each created
# code that no Markdown file under docs/spec names, and for each code in the
# first cell of a Part 8 table row of docs/spec/language/language.md that the
# source does not create. Codes with a lowercase letter (MSL-Xnnn) are
# placeholders and are skipped. Warnings do not fail the check: it exits 0
# unless it cannot run, for example when it finds no created codes (#1138).
set -euo pipefail

cd "$(dirname "$0")/.."

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

scripts/list_created_codes.sh | { grep -v '[a-z]' || true; } > "$tmp_dir/source"
if [ ! -s "$tmp_dir/source" ]; then
  echo "error: found no MSL- codes in packages/markspec" >&2
  exit 1
fi

code_re='MSL-[A-Za-z0-9/_-]*[A-Za-z0-9]'

# Codes that any spec document names.
{ grep -rohE --include='*.md' "$code_re" docs/spec || true; } \
  | sort -u > "$tmp_dir/spec"

# Codes in the first cell of a table row in Part 8 of the language spec.
awk '/^## Part 8/ { on = 1; next } /^## / { on = 0 } on' \
  docs/spec/language/language.md \
  | { grep -oE "^\| \`$code_re\`" || true; } | tr -d '|` ' \
  | { grep -v '[a-z]' || true; } | sort -u > "$tmp_dir/table"

count=0
while read -r code; do
  printf 'warning: %s is created in the source but no file under docs/spec names it\n' \
    "$code" >&2
  count=$((count + 1))
done < <(comm -23 "$tmp_dir/source" "$tmp_dir/spec")

while read -r code; do
  printf 'warning: %s has a row in language.md Part 8 but is not created in the source\n' \
    "$code" >&2
  count=$((count + 1))
done < <(comm -13 "$tmp_dir/source" "$tmp_dir/table")

printf '%d diagnostic documentation warning(s)\n' "$count" >&2
exit 0
