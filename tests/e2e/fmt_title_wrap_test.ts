/**
 * @module tests/e2e/fmt_title_wrap_test
 *
 * E2E: `fmt` wraps an entry title longer than the line width, as `prim fmt`
 * does, and keeps an already wrapped title as it is (#984). The input is the
 * `SAD_DESK_0012` entry of ADR-035, which `fmt` used to join onto one line of
 * 82 columns, so bare `check` reported MSL-F010 on it.
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { markspec, markspecPersist } from "./helpers.ts";

const PROJECT = {
  "project.yaml": "name: title-wrap-e2e\nversion: 0.1.0\n",
};

const WRAPPED =
  `- [SAD_DESK_0012] Read endpoints for documents, rendered entries, and source
  text

  The desk backend shall serve three read endpoints.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;

const JOINED = WRAPPED.replace("source\n  text", "source text");

Deno.test("e2e: fmt wraps a long entry title at the line width (#984)", async () => {
  const { dir, code, stderr } = await markspecPersist(["fmt", "adr.md"], {
    ...PROJECT,
    "adr.md": JOINED,
  });
  try {
    assertEquals(code, 0, stderr);
    assertEquals(await Deno.readTextFile(join(dir, "adr.md")), WRAPPED);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("e2e: check reports no fmt drift on a wrapped entry title (#984)", async () => {
  const { code, stderr } = await markspec(["check"], {
    ...PROJECT,
    "adr.md": WRAPPED,
  });
  assertEquals(code, 0, stderr);
  assertEquals(stderr.includes("MSL-F010"), false, stderr);
});

Deno.test("e2e: fmt honors max_line_length for entry titles (#984)", async () => {
  const { dir, code, stderr } = await markspecPersist(["fmt", "adr.md"], {
    ...PROJECT,
    ".editorconfig": "root = true\n\n[*]\nmax_line_length = 100\n",
    "adr.md": WRAPPED,
  });
  try {
    assertEquals(code, 0, stderr);
    assertStringIncludes(
      await Deno.readTextFile(join(dir, "adr.md")),
      "and source text\n",
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("e2e: a max_line_length below 80 moves the title break earlier (#1054)", async () => {
  const { dir, code, stderr } = await markspecPersist(["fmt", "adr.md"], {
    ...PROJECT,
    ".editorconfig": "root = true\n\n[*]\nmax_line_length = 60\n",
    "adr.md": JOINED,
  });
  try {
    assertEquals(code, 0, stderr);
    assertStringIncludes(
      await Deno.readTextFile(join(dir, "adr.md")),
      "documents, rendered\n  entries, and source text\n",
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("e2e: fmt wraps an entry title in a CRLF file (#1054)", async () => {
  const { dir, code, stderr } = await markspecPersist(["fmt", "adr.md"], {
    ...PROJECT,
    ".editorconfig": "root = true\n\n[*]\nend_of_line = crlf\n",
    "adr.md": JOINED.replaceAll("\n", "\r\n"),
  });
  try {
    assertEquals(code, 0, stderr);
    assertEquals(
      await Deno.readTextFile(join(dir, "adr.md")),
      WRAPPED.replaceAll("\n", "\r\n"),
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("e2e: a title of 61 to 79 columns wraps at max_line_length 60 (#1054)", async () => {
  // 67 columns: below the default 80, above 60.
  const { dir, code, stderr } = await markspecPersist(["fmt", "adr.md"], {
    ...PROJECT,
    ".editorconfig": "root = true\n\n[*]\nmax_line_length = 60\n",
    "adr.md": JOINED.replace(
      "Read endpoints for documents, rendered entries, and source text",
      "Read endpoints for documents and rendered entries",
    ),
  });
  try {
    assertEquals(code, 0, stderr);
    assertStringIncludes(
      await Deno.readTextFile(join(dir, "adr.md")),
      "documents and rendered\n  entries\n",
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

const CRLF_CONFIG = {
  ...PROJECT,
  ".editorconfig": "root = true\n\n[*]\nend_of_line = crlf\n",
  "adr.md": WRAPPED.replaceAll("\n", "\r\n"),
};

Deno.test("e2e: fmt keeps a wrapped entry title in a CRLF file unchanged (#1054)", async () => {
  const { dir, code, stderr } = await markspecPersist(
    ["fmt", "adr.md"],
    CRLF_CONFIG,
  );
  try {
    assertEquals(code, 0, stderr);
    assertEquals(
      await Deno.readTextFile(join(dir, "adr.md")),
      WRAPPED.replaceAll("\n", "\r\n"),
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("e2e: check reports no fmt drift on a wrapped title in a CRLF file (#1054)", async () => {
  const { code, stderr } = await markspec(["check"], CRLF_CONFIG);
  assertEquals(code, 0, stderr);
  assertEquals(stderr.includes("MSL-F010"), false, stderr);
});
