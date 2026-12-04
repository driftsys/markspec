#!/usr/bin/env bash
# Gate for the skills in skills/. Fails when `upskill lint --strict skills`
# fails, or when a skill names an MSL- code that no non-test TypeScript file
# under packages/markspec creates as a quoted string literal. Codes with a
# lowercase letter (MSL-Xnnn) are placeholders and are skipped.
set -euo pipefail

cd "$(dirname "$0")/.."

if command -v upskill >/dev/null 2>&1; then
  upskill=upskill
elif [ -x "$HOME/.local/bin/upskill" ]; then
  upskill="$HOME/.local/bin/upskill"
else
  echo "error: upskill not found; run ./bootstrap or scripts/install_upskill.sh" >&2
  exit 1
fi

status=0
"$upskill" lint --strict skills || status=1

literal="[\"']MSL-[A-Za-z0-9/_-]*[A-Za-z0-9][\"']"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

# Codes the source creates. Only "..." and '...' literals count: backticks
# also mark code in comments, where unimplemented codes are named. Lines that
# only read a code (case, ===, !==, startsWith, includes, has) do not count.
{ grep -rhE --include='*.ts' --exclude='*_test.ts' "$literal" packages/markspec \
  || true; } \
  | { grep -vE "case[[:space:]]+[\"']MSL-|[!=]==[[:space:]]*[\"']MSL-|[\"'][[:space:]]*[!=]==|startsWith\(|includes\(|\.has\(" \
  || true; } \
  | { grep -oE "$literal" || true; } | tr -d "\"'" | sort -u > "$tmp_dir/source"

# Codes the skills name.
{ grep -rohE --include='*.md' --include='*.yaml' 'MSL-[A-Za-z0-9/_-]*[A-Za-z0-9]' \
  skills || true; } | { grep -v '[a-z]' || true; } | sort -u > "$tmp_dir/skills"

if [ ! -s "$tmp_dir/skills" ] || [ ! -s "$tmp_dir/source" ]; then
  echo "error: found no MSL- codes in skills/ or in packages/markspec" >&2
  exit 1
fi

while read -r code; do
  if ! grep -qxF "$code" "$tmp_dir/source"; then
    printf 'error: %s is named in %s but not created in the source\n' "$code" \
      "$(grep -rlF --include='*.md' --include='*.yaml' -- "$code" skills \
        | paste -sd' ' -)" >&2
    status=1
  fi
done < "$tmp_dir/skills"

exit "$status"
