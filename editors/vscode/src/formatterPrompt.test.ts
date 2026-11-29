import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXTENSION_ID,
  formatterPromptMessage,
  shouldOfferFormatter,
} from "./formatterPrompt";

const base = {
  trusted: true,
  suppressed: false,
  currentFormatter: undefined as string | undefined,
};

test("extension id matches package.json publisher.name", () => {
  const pkg = JSON.parse(
    readFileSync(join(__dirname, "..", "package.json"), "utf8"),
  ) as { publisher: string; name: string };
  assert.equal(EXTENSION_ID, `${pkg.publisher}.${pkg.name}`);
});

test("offers when no formatter is set", () => {
  assert.equal(shouldOfferFormatter(base), true);
});

test("offers when another formatter is set", () => {
  assert.equal(
    shouldOfferFormatter({ ...base, currentFormatter: "other.fmt" }),
    true,
  );
});

test("does not offer when MarkSpec is already the formatter", () => {
  assert.equal(
    shouldOfferFormatter({ ...base, currentFormatter: EXTENSION_ID }),
    false,
  );
});

test("does not offer in an untrusted workspace", () => {
  assert.equal(shouldOfferFormatter({ ...base, trusted: false }), false);
});

test("does not offer after Don't ask again", () => {
  assert.equal(shouldOfferFormatter({ ...base, suppressed: true }), false);
});

test("message names the current formatter only when one is set", () => {
  const plain = formatterPromptMessage(undefined);
  assert.equal(
    plain,
    "This project uses MarkSpec. Use MarkSpec to format Markdown files in this workspace?",
  );
  assert.equal(formatterPromptMessage(null), plain);
  assert.equal(formatterPromptMessage(""), plain);
  assert.equal(
    formatterPromptMessage("other.fmt"),
    `${plain} (Currently: other.fmt)`,
  );
});
