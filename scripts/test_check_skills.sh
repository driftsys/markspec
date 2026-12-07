#!/usr/bin/env bash
# Exercise scripts/check_skills.sh on small fixture trees, with a stub
# upskill that records its arguments, so that the gate's checks are tested
# without a download.
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
test_dir="$(mktemp -d)"
trap 'rm -rf "$test_dir"' EXIT
failures=0

# Build a fixture repository in "$test_dir/$4" and print its path:
#   $1  text of skills/demo/SKILL.md, after its front matter
#   $2  extra lines of packages/markspec/mod.ts; the file always creates
#       MSL-T020, so the list of created codes is never empty
#   $3  exit status of the stub upskill
#   $4  name of the fixture directory
make_fixture() {
  local dir="$test_dir/$4"
  mkdir -p "$dir/scripts" "$dir/skills/demo" "$dir/packages/markspec" "$dir/bin"
  cp "$repo_dir/scripts/check_skills.sh" "$repo_dir/scripts/list_created_codes.sh" \
    "$dir/scripts/"
  printf -- '---\nname: demo\n---\n\n%s\n' "$1" > "$dir/skills/demo/SKILL.md"
  printf 'report("MSL-T020", "x");\n%s\n' "$2" > "$dir/packages/markspec/mod.ts"
  printf '#!/bin/sh\necho "$@" > "%s/upskill-args"\nexit %s\n' "$dir" "$3" \
    > "$dir/bin/upskill"
  chmod +x "$dir/bin/upskill"
  printf '%s' "$dir"
}

fail() {
  printf 'FAIL %s\n' "$1" >&2
  failures=1
}

# Run the check in the fixture `$3` and compare its exit status with `$1`.
expect() {
  local want="$1" name="$2" dir="$3" got=0
  PATH="$dir/bin:$PATH" bash "$dir/scripts/check_skills.sh" \
    > "$dir/out" 2>&1 || got=$?
  if [ "$got" -ne "$want" ]; then
    fail "$name: exit $got, expected $want"
    sed 's/^/  /' "$dir/out" >&2
  else
    printf 'ok   %s\n' "$name"
  fi
}

# Expect the check in fixture `$3` to report `$2` as a code that the source
# does not create, named in the skill file `$4`.
expect_missing() {
  local name="$1" code="$2" dir="$3" file="${4:-skills/demo/SKILL.md}"
  expect 1 "$name" "$dir"
  grep -qF "$code is named in $file but not created in the source" "$dir/out" \
    || fail "$name: no 'not created' message for $code in $file"
}

dir="$(make_fixture 'See MSL-T020.' '' 0 pass)"
expect 0 "created code passes" "$dir"
[ "$(cat "$dir/upskill-args")" = "lint --strict skills" ] \
  || fail "upskill is not called as 'lint --strict skills'"

expect 0 "placeholder is skipped" \
  "$(make_fixture 'See MSL-T020 and MSL-Xnnn.' '' 0 placeholder)"
expect 0 "code created by a helper call passes" \
  "$(make_fixture 'See MSL-A060.' 'return report("MSL-A060", "x");' 0 helper)"

expect 0 "code printed after its severity passes" \
  "$(make_fixture 'See MSL-L201.' 'console.error("error: MSL-L201: x");' 0 printed)"

expect_missing "unknown code fails" MSL-Z999 \
  "$(make_fixture 'See MSL-Z999.' '' 0 unknown)"
expect_missing "truncated code fails" MSL-P02 \
  "$(make_fixture 'See MSL-P02.' 'report("MSL-P021", "x");' 0 truncated)"

# A line that only reads a code does not create it.
expect_missing "code in a case label fails" MSL-S010 \
  "$(make_fixture 'See MSL-S010.' 'case "MSL-S010": break;' 0 case)"
expect_missing "code compared with === fails" MSL-S010 \
  "$(make_fixture 'See MSL-S010.' 'if (d.code === "MSL-S010") {}' 0 eq)"
expect_missing "code compared with !== fails" MSL-S010 \
  "$(make_fixture 'See MSL-S010.' 'if (d.code !== "MSL-S010") {}' 0 neq)"
expect_missing "code on the left of === fails" MSL-S010 \
  "$(make_fixture 'See MSL-S010.' 'if ("MSL-S010" === d.code) {}' 0 eqleft)"
expect_missing "code in startsWith fails" MSL-Q \
  "$(make_fixture 'See MSL-Q.' 'd.code.startsWith("MSL-Q");' 0 starts)"
expect_missing "code in includes fails" MSL-S010 \
  "$(make_fixture 'See MSL-S010.' 'codes.includes("MSL-S010");' 0 includes)"
expect_missing "code in has fails" MSL-S010 \
  "$(make_fixture 'See MSL-S010.' 'codes.has("MSL-S010");' 0 has)"
# shellcheck disable=SC2016 # the backticks are literal fixture text
expect_missing "code only in backticks fails" MSL-M050 \
  "$(make_fixture 'See MSL-M050.' '/** `MSL-M050` is deferred. */' 0 backtick)"

dir="$(make_fixture 'See MSL-R019.' '' 0 testfile)"
printf 'report("MSL-R019", "x");\n' > "$dir/packages/markspec/mod_test.ts"
expect_missing "code created only in a test file fails" MSL-R019 "$dir"

dir="$(make_fixture 'See MSL-R019.' '' 0 notts)"
printf '"MSL-R019"\n' > "$dir/packages/markspec/notes.md"
expect_missing "code only in a non-TypeScript file fails" MSL-R019 "$dir"

dir="$(make_fixture 'See MSL-T020.' '' 0 yaml)"
printf 'description: see MSL-Z998\n' > "$dir/skills/demo.bundle.yaml"
expect_missing "unknown code in a bundle file fails" MSL-Z998 "$dir" \
  skills/demo.bundle.yaml

expect 1 "upskill lint failure fails" \
  "$(make_fixture 'See MSL-T020.' '' 1 lint)"

dir="$(make_fixture 'See MSL-T020.' '' 0 noskills)"
rm -rf "$dir/skills/demo"
expect 1 "no codes in skills fails" "$dir"
grep -qF "found no MSL- codes" "$dir/out" \
  || fail "no codes in skills: no 'found no MSL- codes' message"

exit "$failures"
