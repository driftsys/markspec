/**
 * @module cli/commands/insert
 *
 * `markspec insert` — append a scaffolded entry block to a file
 * (agent write path).
 */

import { Command } from "@cliffy/command";
import { frontMatterDefaults, parseFile } from "../../core/mod.ts";
import {
  assertNotDeliveredTarget,
  compileProject,
  owningProjectEntries,
} from "../helpers.ts";
import { nextDisplayId, resolveTypePattern } from "./id_helpers.ts";
import { buildScaffold, reportMissingAttributes } from "./scaffold.ts";

export const insertCmd = new Command()
  .description("Append a scaffolded entry block to <file> (agent write path)")
  .option("--print", "Also echo the inserted block to stdout for inspection")
  .option(
    "--scope <scope:string>",
    "Value for the {scope} placeholder: required when the type's " +
      "display-id-pattern is numbered with {scope}, rejected otherwise",
  )
  .arguments("<type:string> <file:string>")
  .action(
    async (
      options: { print?: boolean; scope?: string },
      typeName: string,
      filePath: string,
    ) => {
      // Verify target exists before doing project work.
      let original: string;
      try {
        original = await Deno.readTextFile(filePath);
      } catch {
        console.error(`error: ${filePath}: file not found`);
        Deno.exit(1);
      }

      const { result, chain, defaults } = await compileProject([filePath], {
        projectWide: false,
        applyDefaults: false,
      });
      if (!chain) {
        console.error(`error: insert requires a profile; none configured`);
        Deno.exit(1);
      }
      // Delivered corpus/docs files are read-only (ADR-030) — never append to
      // a profile package's file (#700).
      assertNotDeliveredTarget([filePath], [chain]);
      const pattern = resolveTypePattern(typeName, chain, "insert", [filePath]);
      // The compile result holds the target file and the delivered-corpus
      // and locked-upstream entries. The other files of the target file's
      // project count too, so the minted ID is not one of theirs (#1047).
      const displayId = nextDisplayId(
        pattern,
        [
          ...result.entries.values(),
          ...await owningProjectEntries(filePath),
        ],
        options.scope,
      );

      const { ulid } = await import("@std/ulid");
      const id = ulid();

      // ID allocation skips default resolution. Read the target's front-matter
      // defaults from the same text the scaffold will follow.
      const document = result.documents.size > 0
        ? (await parseFile(original, { file: filePath })).document
        : undefined;
      const documents = document
        ? new Map([[filePath, frontMatterDefaults(document.attributes)]])
        : undefined;
      const { block, missingAttributes } = buildScaffold(
        displayId,
        typeName,
        id,
        chain.effective,
        { file: filePath, defaults: { ...defaults, documents } },
      );

      // Ensure exactly one blank line between existing content and the
      // new block. If the file ends without a trailing newline, add one
      // first.
      const separator = original.length === 0 || original.endsWith("\n\n")
        ? ""
        : original.endsWith("\n")
        ? "\n"
        : "\n\n";
      await Deno.writeTextFile(filePath, original + separator + block);

      if (options.print) {
        console.log(block);
      }
      console.error(`insert: appended ${displayId} to ${filePath}`);
      reportMissingAttributes("insert", displayId, missingAttributes);
    },
  );
