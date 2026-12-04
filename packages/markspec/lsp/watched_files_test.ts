import { assertEquals } from "@std/assert";
import {
  isEditorConfigUri,
  isLockfileOnlyChange,
  relevantWatchedUris,
} from "./watched_files.ts";

Deno.test("isLockfileOnlyChange: lock-only batch → true", () => {
  assertEquals(isLockfileOnlyChange(["file:///proj/markspec.lock"]), true);
});

Deno.test("isLockfileOnlyChange: profile file → false", () => {
  assertEquals(isLockfileOnlyChange(["file:///proj/.markspec.yaml"]), false);
});

Deno.test("isLockfileOnlyChange: lockfile and manifest batch → false", () => {
  assertEquals(
    isLockfileOnlyChange([
      "file:///proj/markspec.lock",
      "file:///proj/profiles/p/markspec.yaml",
    ]),
    false,
  );
});

Deno.test("isLockfileOnlyChange: empty batch → false", () => {
  assertEquals(isLockfileOnlyChange([]), false);
});

Deno.test("relevantWatchedUris: keeps watched config files and drops other files", () => {
  assertEquals(
    relevantWatchedUris([
      "file:///proj/docs/reqs.md",
      "file:///proj/markspec.lock",
      "file:///proj/.markspec.yaml",
      "file:///proj/sub/project.yaml",
      "file:///proj/profiles/p/markspec.yaml",
      "file:///proj/src/main.rs",
    ]),
    [
      "file:///proj/markspec.lock",
      "file:///proj/.markspec.yaml",
      "file:///proj/sub/project.yaml",
      "file:///proj/profiles/p/markspec.yaml",
    ],
  );
});

Deno.test("relevantWatchedUris: all-unowned batch → empty", () => {
  assertEquals(relevantWatchedUris(["file:///proj/a.md"]), []);
});

Deno.test("isEditorConfigUri: an .editorconfig is not a profile-reload file (#984)", () => {
  const uri = "file:///p/docs/.editorconfig";
  assertEquals(isEditorConfigUri(uri), true);
  assertEquals(isEditorConfigUri("file:///p/editorconfig.md"), false);
  assertEquals(relevantWatchedUris([uri]), []);
});
