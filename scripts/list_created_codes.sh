#!/usr/bin/env bash
# Print, one per line and sorted, the MSL- codes that a non-test TypeScript
# file under packages/markspec creates: as a quoted string literal, or printed
# inside a string as `error: MSL-...` (or `warning:`, `info:`). Shared by
# scripts/check_skills.sh and scripts/check_diagnostic_docs.sh. Run it from
# the repository root.
set -euo pipefail

literal="[\"']MSL-[A-Za-z0-9/_-]*[A-Za-z0-9][\"']"

# Only "..." and '...' literals count: backticks also mark code in comments,
# where unimplemented codes are named. Lines that only read a code (case,
# ===, !==, startsWith, includes, has) do not count.
{
  { grep -rhE --include='*.ts' --exclude='*_test.ts' "$literal" packages/markspec \
  || true; } \
  | { grep -vE "case[[:space:]]+[\"']MSL-|[!=]==[[:space:]]*[\"']MSL-|[\"'][[:space:]]*[!=]==|startsWith\(|includes\(|\.has\(" \
  || true; } \
  | { grep -oE "$literal" || true; } | tr -d "\"'"
  # A code that a string prints after its severity, as in
  # console.error("error: MSL-L201: ..."). The opening quote or backtick must
  # come directly before the severity, so comments do not count.
  { grep -rhoE --include='*.ts' --exclude='*_test.ts' \
    "[\"'\`](error|warning|info): MSL-[A-Za-z0-9/_-]*[A-Za-z0-9]" packages/markspec \
    || true; } | sed -E 's/^.*: //'
} | sort -u
