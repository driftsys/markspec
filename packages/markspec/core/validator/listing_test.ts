import { assertEquals } from "@std/assert";
import type { Directive } from "../model/mod.ts";
import { isGlossaryDocument } from "./listing.ts";

/** A directive named `name` on line `line` of `terms.md`. */
function directive(name: string, line = 1): Directive {
  return { name, payload: "", location: { file: "terms.md", line, column: 1 } };
}

Deno.test("isGlossaryDocument: the glossary.md filename is a glossary", () => {
  assertEquals(isGlossaryDocument("docs/glossary.md", []), true);
  assertEquals(isGlossaryDocument("docs/Glossary.MD", []), true);
});

Deno.test("isGlossaryDocument: one markspec:glossary directive is a glossary", () => {
  assertEquals(isGlossaryDocument("terms.md", [directive("glossary")]), true);
});

Deno.test("isGlossaryDocument: a file with no glossary trigger is not a glossary", () => {
  assertEquals(isGlossaryDocument("terms.md", []), false);
  assertEquals(
    isGlossaryDocument("terms.md", [directive("references")]),
    false,
  );
  // A directive that is not a listing kind does not count.
  assertEquals(isGlossaryDocument("terms.md", [directive("toc")]), false);
  // It is not one of several listing directives either.
  assertEquals(
    isGlossaryDocument("terms.md", [
      directive("toc", 1),
      directive("glossary", 3),
    ]),
    true,
  );
});

Deno.test("isGlossaryDocument: the filename trigger wins over one conflicting directive", () => {
  assertEquals(
    isGlossaryDocument("glossary.md", [directive("references")]),
    true,
  );
  assertEquals(
    isGlossaryDocument("references.md", [directive("glossary")]),
    false,
  );
});

Deno.test("isGlossaryDocument: with several listing directives the first applies", () => {
  assertEquals(
    isGlossaryDocument("terms.md", [
      directive("glossary", 1),
      directive("references", 3),
    ]),
    true,
  );
  assertEquals(
    isGlossaryDocument("glossary.md", [
      directive("references", 1),
      directive("glossary", 3),
    ]),
    false,
  );
});
