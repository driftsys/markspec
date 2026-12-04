---
schema: 1
name: markspec-prose-review
description: |
  Use when reviewing MarkSpec entry bodies for prose quality — checks single-responsibility, active voice, measurability, ambiguity, EARS pattern correctness, and Gherkin scenario completeness.
---

## Overview

Apply this checklist to each entry body under review. Work entry-by-entry.
Report each finding with the entry's display ID, the violated criterion, and a
concrete rewrite suggestion.

## Checklist

### 1. Single responsibility

- [ ] The body expresses exactly one requirement.
- [ ] No "and", "as well as", or semicolons joining two distinct obligations.

**Flag:** "The system shall compute X and log Y." → split into two entries.

---

### 2. Active voice

- [ ] Subject performs the action: "The `<module>` shall `<verb>`…"
- [ ] No passive constructions: "shall be computed by", "is handled", "will be
      provided".

**Flag:** "The brake pressure shall be monitored by the safety module." → "The
safety module shall monitor the brake pressure."

---

### 3. Measurability

- [ ] Every performance claim has a unit and a numeric threshold or tolerance.
- [ ] No bare adjectives: "fast", "reliable", "accurate", "sufficient",
      "appropriate", "user-friendly".
- [ ] Time bounds use SI units or ms/s: "within 200 ms", not "quickly".
- [ ] Percentages are explicit: "≥ 99.9 %", not "high availability".

**Flag:** "The system shall respond rapidly." → "The system shall respond within
200 ms of receiving the request."

---

### 4. Unambiguity

- [ ] No pronoun references without clear antecedents: "it", "this", "they",
      "the aforementioned".
- [ ] All abbreviations are defined in a glossary or expanded on first use.
- [ ] No vague quantifiers: "several", "a number of", "some", "many".
- [ ] Modal keywords follow the project's `modal-keywords.casing` (lowercase by
      default, uppercase `shall`/`must` under `rfc8174`); RFC 2119 words:
      `shall` (mandatory), `should` (recommended), `may` (optional). No bare
      "will"; no bare "must" unless `must` is the project's mandatory word
      (under `rfc8174`, `fmt` writes it as `MUST`).
- [ ] No emphasis around modal verbs (`_shall_`, `**must**`). Emphasis can hide
      a modal keyword from the checks. Under the default casing, a visible
      uppercase `MUST` gets MSL-M060; `_SHALL_` gets no MSL-M060 warning, but
      `markspec fmt` still lowercases it (`_SHALL_` becomes `_shall_`, and
      `__SHALL__` becomes `**shall**`, both in one pass). Under `rfc8174`, `fmt`
      uppercases a visible lowercase `shall` or `must` in the body of every
      Markdown entry, while the MSL-M062 info reports a lowercase keyword only
      in a `Requirement` entry. Single-underscore emphasis (`_must_`) hides the
      keyword from that uppercase rewrite, and `__shall__` needs two `fmt`
      passes (`**shall**`, then `**SHALL**`). Remove the emphasis from the
      keyword.

**Flag:** "It shall process them within the defined timeout." → name the subject
and define both referents explicitly.

---

### 5. Independent verifiability

- [ ] A tester unfamiliar with the author can write a pass/fail test from this
      entry alone.
- [ ] No implicit context required ("as described in the design doc", "per
      §3.2").
- [ ] The acceptance condition is observable, not internal: "the system shall
      assert the fault flag on CAN bus 0x1A0" not "the system shall detect the
      fault internally".

---

### 6. EARS correctness (if EARS style is used)

- [ ] Exactly one EARS keyword opens the sentence: When / While / Where / If /
      _(none for ubiquitous)_.
- [ ] Event-driven: "When `<single discrete event>`, the `<subject>` shall…" —
      trigger is a single observable event, not a state.
- [ ] State-driven: "While `<persistent state>`, the `<subject>` shall…" —
      condition is a mode or state, not an event.
- [ ] Optional: "Where `<feature>` is enabled, the `<subject>` shall…" — gated
      on a configuration flag or variant, not a runtime event.
- [ ] Unwanted: "If `<fault/condition>`, then the `<subject>` shall `<response>`
      within `<time>`." — `then` and the response time are mandatory; without
      `then`, `markspec lint` reports MSL-Q100.
- [ ] No more than two patterns combined in one sentence.

---

### 7. Gherkin correctness (if Gherkin style is used)

- [ ] In a criteria scenario (an entry of a Requirement or Contract type), each
      scenario has exactly one `When` step (one triggering action). In a Test
      entry, the block is a procedure: a `When` after a `Then` opens a new
      numbered step, so several `When` steps are allowed.
- [ ] `Given` describes observable pre-conditions, not implementation setup.
- [ ] `Then` assertions are independently verifiable outcomes, not internal
      state.
- [ ] No pronoun references across steps ("it", "the result").
- [ ] Every scenario of a criteria block has a `Then` step (MSL-B064).
- [ ] Scenario names in one entry are unique and not empty (MSL-B060, MSL-B061);
      a locator can address only such a scenario.
- [ ] `Verifies:` trailer on the test entry links to the requirement these
      scenarios verify. A `[Scenario name]` locator must match a scenario name
      of the target (MSL-L007). A hand-written `Verified-by:` is an error
      (MSL-A030).

---

## Reporting format

For each finding:

```text
[DISPLAY_ID] <criterion violated>
  Found:   "<verbatim offending text>"
  Issue:   <one-sentence explanation>
  Suggest: "<concrete rewrite>"
```

Summarise at the end: total entries reviewed, findings by criterion, entries
with no findings.

## Tool support

Run `markspec lint` first. Its prose rules (modal verbs, EARS, passive voice,
INCOSE rules, glossary terms) report many of the findings above with the rule
code, so the review can concentrate on the criteria that a tool cannot judge:
single responsibility, measurability, and independent verifiability.
