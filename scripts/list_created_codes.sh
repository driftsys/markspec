#!/usr/bin/env bash
# Print, one per line and sorted, the MSL- codes that a non-test TypeScript
# file under packages/markspec creates as a quoted string literal. Shared by
# scripts/check_skills.sh and scripts/check_diagnostic_docs.sh. Run it from
# the repository root.
set -euo pipefail

literal="[\"']MSL-[A-Za-z0-9/_-]*[A-Za-z0-9][\"']"

# Only "..." and '...' literals count: backticks also mark code in comments,
# where unimplemented codes are named. Lines that only read a code (case,
# ===, !==, startsWith, includes, has) do not count.
{ grep -rhE --include='*.ts' --exclude='*_test.ts' "$literal" packages/markspec \
  || true; } \
  | { grep -vE "case[[:space:]]+[\"']MSL-|[!=]==[[:space:]]*[\"']MSL-|[\"'][[:space:]]*[!=]==|startsWith\(|includes\(|\.has\(" \
  || true; } \
  | { grep -oE "$literal" || true; } | tr -d "\"'" | sort -u
