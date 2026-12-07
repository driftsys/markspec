/**
 * @module cli/commands/insert
 *
 * `markspec insert` — append a scaffolded entry block to a file
 * (agent write path).
 */

import { Command } from "@cliffy/command";
import { dirname, resolve } from "@std/path";
import {
  discoverProjectRoot,
  effectiveFrontMatterKeys,
  frontMatterDefaults,
  loadProfileForCommand,
  parseFile,
} from "../../core/mod.ts";
import {
  assertNotDeliveredTarget,
  compileProject,
  owningProjectEntries,
  readFile,
  resolvePathProject,
} from "../helpers.ts";
import { nextDisplayId, resolveTypePattern } from "./id_helpers.ts";
import {
  buildScaffold,
  missingScaffoldAttributes,
  reportMissingAttributes,
} from "./scaffold.ts";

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
      options: { print?: boolean; scope?: string; quiet?: boolean },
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

      const project = await resolvePathProject(
        "insert",
        [filePath],
        options.quiet,
      );
      // The package that contains a delivered file can have its own project
      // config. Also check the working directory's profiles before compiling
      // against that package. This lookup only checks for read-only files.
      const cwd = Deno.cwd();
      const cwdRoots = new Set([
        await project.resolver.ownerOf(cwd),
        await discoverProjectRoot(cwd, readFile),
      ]);
      cwdRoots.delete(project.projectRoot);
      for (const root of cwdRoots) {
        if (root === undefined) continue;
        const { chain } = await loadProfileForCommand(root, readFile);
        assertNotDeliveredTarget([filePath], [chain]);
      }

      const { result, chain, defaults, corpusEntries, toolConfig } =
        await compileProject([
          filePath,
        ], {
          ...project,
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
      const projectEntries = await owningProjectEntries(
        filePath,
        project.resolver,
        chain.effective,
      );
      const displayId = nextDisplayId(
        pattern,
        [...result.entries.values(), ...projectEntries],
        options.scope,
      );

      const { ulid } = await import("@std/ulid");
      const id = ulid();

      // Ensure exactly one blank line between existing content and the
      // new block. If the file ends without a trailing newline, add one
      // first.
      const separator = original.length === 0 || original.endsWith("\n\n")
        ? ""
        : original.endsWith("\n")
        ? "\n"
        : "\n\n";
      const file = resolve(filePath);
      const block = buildScaffold(
        displayId,
        typeName,
        id,
        chain.effective,
        file,
      );
      const updated = original + separator + block;
      const { entries, document } = await parseFile(updated, {
        file,
        frontMatterKeys: await project.resolver.ownerOf(dirname(resolve(file)))
          ? effectiveFrontMatterKeys(toolConfig, chain.effective)
          : [],
      });
      const documents = document
        ? new Map([[file, frontMatterDefaults(document.attributes)]])
        : undefined;
      // Replace the discovered target entries with the entries check will
      // parse after the append, including all types sharing its defaults.
      const targetIndex = projectEntries.findIndex((entry) =>
        entry.location.file === file
      );
      const beforeTarget = targetIndex < 0
        ? projectEntries.length
        : targetIndex;
      const missingAttributes = missingScaffoldAttributes(
        id,
        [
          ...corpusEntries,
          ...projectEntries.slice(0, beforeTarget),
          ...entries,
          ...projectEntries.slice(beforeTarget).filter((entry) =>
            entry.location.file !== file
          ),
        ],
        chain.effective,
        { ...defaults, documents },
      );
      await Deno.writeTextFile(filePath, updated);

      if (options.print) {
        console.log(block);
      }
      console.error(`insert: appended ${displayId} to ${filePath}`);
      reportMissingAttributes("insert", displayId, missingAttributes);
    },
  );
