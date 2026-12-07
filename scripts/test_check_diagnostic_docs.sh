#!/usr/bin/env bash
# Exercise scripts/check_diagnostic_docs.sh on small fixture trees.
# shellcheck disable=SC2016 # backticks in the fixtures are literal Markdown
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
test_dir="$(mktemp -d)"
trap 'rm -rf "$test_dir"' EXIT
failures=0

# Build a fixture repository in "$test_dir/$4" and print its path:
#   $1  extra lines of packages/markspec/mod.ts; the file always creates
#       MSL-T020, and docs/spec/other.md always names it, so the list of
#       created codes is never empty
#   $2  extra Part 8 table rows; the table always has a row for MSL-T020
#   $3  text of docs/spec/other.md
#   $4  name of the fixture directory
make_fixture() {
  local dir="$test_dir/$4"
  mkdir -p "$dir/scripts" "$dir/packages/markspec" "$dir/docs/spec/language"
  cp "$repo_dir/scripts/check_diagnostic_docs.sh" \
    "$repo_dir/scripts/list_created_codes.sh" "$dir/scripts/"
  printf 'report("MSL-T020");\n%s\n' "$1" > "$dir/packages/markspec/mod.ts"
  printf '# Spec\n\n## Part 8 — Lint Rules\n\n### 8.1 Rules\n\n| ID | Rule |\n| -- | ---- |\n| `MSL-T020` | base |\n%s\n\n## Part 9 — Configuration\n\n| `MSL-Z900` | not in Part 8 |\n' \
    "$2" > "$dir/docs/spec/language/language.md"
  printf 'See MSL-T020.\n%s\n' "$3" > "$dir/docs/spec/other.md"
  printf '%s' "$dir"
}

fail() {
  printf 'FAIL %s\n' "$1" >&2
  failures=1
}

# Run the check in fixture `$2` and compare the error lines with `$3` (one
# per line, in output order; the empty string for none). The check must exit
# 0 when `$3` is empty and 1 otherwise, and its summary line must give the
# count.
expect() {
  local name="$1" dir="$2" want="$3" got=0 count=0 status=0
  bash "$dir/scripts/check_diagnostic_docs.sh" > "$dir/stdout" 2> "$dir/out" \
    || got=$?
  [ -n "$want" ] && status=1
  if [ "$got" -ne "$status" ]; then
    fail "$name: exit $got, expected $status"
    sed 's/^/  /' "$dir/out" >&2
    return
  fi
  # Warnings and the summary are messages: they go to stderr only.
  if [ -s "$dir/stdout" ]; then
    fail "$name: wrote to stdout"
    sed 's/^/  /' "$dir/stdout" >&2
    return
  fi
  [ -n "$want" ] && count="$(printf '%s\n' "$want" | wc -l | tr -d ' ')"
  if ! grep -qx "$count diagnostic documentation error(s)" "$dir/out"; then
    fail "$name: no summary line with count $count"
    sed 's/^/  /' "$dir/out" >&2
  elif [ "$(grep '^error:' "$dir/out" || true)" != "$want" ]; then
    fail "$name: unexpected errors"
    sed 's/^/  /' "$dir/out" >&2
  else
    printf 'ok   %s\n' "$name"
  fi
}

undocumented() {
  printf 'error: %s is created in the source but no file under docs/spec names it' "$1"
}
unemitted() {
  printf 'error: %s has a row in language.md Part 8 but is not created in the source' "$1"
}

expect "documented and emitted code passes" \
  "$(make_fixture 'report("MSL-T020");' '| `MSL-T020` | ok |' '' clean)" ""

expect "code named only outside Part 8 counts as documented" \
  "$(make_fixture 'report("MSL-Q101");' '' 'See `MSL-Q101`.' other)" ""

expect "undocumented code fails" \
  "$(make_fixture 'report("MSL-A060");' '' '' undocumented)" \
  "$(undocumented MSL-A060)"

expect "Part 8 row without an emitter fails" \
  "$(make_fixture '' '| `MSL-R011` | gone |' '' unemitted)" \
  "$(unemitted MSL-R011)"

expect "a row after Part 8 is not a Part 8 row" \
  "$(make_fixture 'report("MSL-T020");' '' 'See MSL-T020.' afterpart)" ""

expect "a code in Part 8 prose or a later cell is not a row code" \
  "$(make_fixture 'report("MSL-T020");' "| \`MSL-T020\` | \`MSL-Q998\` names another code |
Prose names \`MSL-Q999\`." '' firstcell)" ""

dir="$(make_fixture 'report("MSL-T020"); report("MSL-A061");' '| `MSL-T020` | ok |' '' guide)"
mkdir -p "$dir/docs/guide"
printf 'See MSL-A061.\n' > "$dir/docs/guide/a.md"
expect "a code named only outside docs/spec fails" "$dir" \
  "$(undocumented MSL-A061)"

expect "a multi-segment code is matched whole" \
  "$(make_fixture 'report("MSL-PROFILE-COLOR-003");' '' 'See MSL-PROFILE-COLOR-003.' multi)" ""

dir="$(make_fixture 'report("MSL-A064");' '' '' jsononly)"
printf '{ "code": "MSL-A064" }\n' > "$dir/docs/spec/schema.json"
expect "a code named only in a non-Markdown spec file fails" "$dir" \
  "$(undocumented MSL-A064)"

expect "a longer documented code does not document its prefix" \
  "$(make_fixture 'report("MSL-A06");' '' 'See MSL-A061.' substring)" \
  "$(undocumented MSL-A06)"

expect "a Part 8 row code is not created by a longer created code" \
  "$(make_fixture 'report("MSL-A061");' '| `MSL-A06` | x |' 'See MSL-A061.' rowsubstring)" \
  "$(unemitted MSL-A06)"

expect "both kinds of error, undocumented first" \
  "$(make_fixture 'report("MSL-A062");' '| `MSL-R011` | gone |' '' both)" \
  "$(undocumented MSL-A062)
$(unemitted MSL-R011)"

expect "a code read only in a comparison is not created" \
  "$(make_fixture 'if (c === "MSL-R002") {}' '| `MSL-R002` | x |' '' compare)" \
  "$(unemitted MSL-R002)"

dir="$(make_fixture '' '| `MSL-R019` | x |' '' testfile)"
printf 'report("MSL-R019");\n' > "$dir/packages/markspec/mod_test.ts"
expect "a code created only in a test file is not created" "$dir" \
  "$(unemitted MSL-R019)"

expect "placeholder codes are skipped" \
  "$(make_fixture 'report("MSL-Xnnn");' '| `MSL-Wnnn` | x |' '' placeholder)" ""

# shellcheck disable=SC2016 # the backticks are literal fixture text
expect "a code only in backticks in the source is not created" \
  "$(make_fixture '/** `MSL-A063` */' '' '' backtick)" ""

# shellcheck disable=SC2016 # the backticks are literal fixture text
expect "a code printed after its severity is created" \
  "$(make_fixture 'console.error("error: MSL-L201: a");
console.error('"'"'warning: MSL-L202: b'"'"');
console.error(`info: MSL-L203: c`);' '' '' printed)" \
  "$(undocumented MSL-L201)
$(undocumented MSL-L202)
$(undocumented MSL-L203)"

dir="$(make_fixture '' '' '' printedtest)"
printf 'console.error("error: MSL-R020: x");\n' \
  > "$dir/packages/markspec/mod_test.ts"
expect "a code printed only in a test file is not created" "$dir" ""

expect "a severity and code in a comment are not created" \
  "$(make_fixture '// error: MSL-Z901 is planned' '' '' printedcomment)" ""

# Run the check in fixture `$2` and expect exit 1 with the stderr message `$3`
# and nothing on stdout.
expect_cannot_run() {
  local name="$1" dir="$2" message="$3" got=0
  bash "$dir/scripts/check_diagnostic_docs.sh" > "$dir/stdout" 2> "$dir/out" \
    || got=$?
  if [ "$got" -eq 1 ] && grep -qF "$message" "$dir/out" \
    && [ ! -s "$dir/stdout" ]; then
    printf 'ok   %s\n' "$name"
  else
    fail "$name: exit $got, expected 1 with '$message' on stderr only"
    sed 's/^/  /' "$dir/out" >&2
  fi
}

dir="$(make_fixture '' '' '' nospec)"
rm "$dir/docs/spec/language/language.md"
expect_cannot_run "a missing language.md fails" "$dir" \
  "docs/spec/language/language.md not found"

dir="$(make_fixture '' '' '' norows)"
printf '# Spec\n\n## Part 8 — Lint Rules\n\nNo tables.\n' \
  > "$dir/docs/spec/language/language.md"
expect_cannot_run "a Part 8 with no code rows fails" "$dir" \
  "found no code rows in Part 8"

dir="$(make_fixture '' '' '' empty)"
printf '\n' > "$dir/packages/markspec/mod.ts"
expect_cannot_run "no created codes fails" "$dir" "found no MSL- codes"

exit "$failures"
