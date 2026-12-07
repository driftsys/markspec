/**
 * @module cli/commands/lint
 *
 * `markspec lint` — run prose-quality rules on entries (lexicon,
 * structural, suppression hygiene).
 */

import { Command } from "@cliffy/command";
import type { DeliveredText } from "../../core/mod.ts";
import { compileProject, resolveScope } from "../helpers.ts";

export const lintCmd = new Command()
  .description(
    "Run prose-quality rules on entries (lexicon, structural, suppression hygiene)",
  )
  .option(
    "--format <format:string>",
    "Output format (json|text)",
    { default: "text" },
  )
  .option("--strict", "Promote warnings to errors")
  .arguments("[...paths:string]")
  .action(
    async (
      options: { format?: string; strict?: boolean; quiet?: boolean },
      ...paths: string[]
    ) => {
      const scope = await resolveScope(paths, {
        verb: "linting",
        quiet: options.quiet === true || options.format === "json",
        silent: options.quiet === true,
      });
      const { computeScoreRollup, isCorpusEntry, runLint } = await import(
        "../../core/mod.ts"
      );
      const glossary = await glossaryReader();
      // Each project group is compiled and linted with its own profile
      // (#845). A group without a project root is linted without a profile.
      const groupResults = [];
      for (const group of scope.groups) {
        const { result, chain, corpusDocuments } = await compileProject(
          group.files,
          {
            projectRoot: group.projectRoot ?? null,
            projectWide: scope.projectWide,
          },
        );
        // `result.entries` is the merged project + delivered-corpus set. Pass
        // it whole with the active profile: `runLint` keeps corpus entries in
        // its resolver indexes but never emits diagnostics for them (ADR-030
        // §D4), and the profile scopes profile-typed entries into prose
        // analysis (#675).
        const entries = [...result.entries.values()];
        // Glossary files among the group's files silence Q500 for their
        // terms (#1137). Explicit arguments are the exact scope, so a glossary
        // that is not named is not read. The glossaries that the profile
        // delivers always apply, as its entries do (#1156).
        const groupLint = await runLint({
          entries,
          profile: chain?.effective,
          glossaryFilePaths: [
            ...await glossary.filesAmong(group.files),
            ...glossary.filesAmongDelivered(corpusDocuments),
          ],
          readFile: glossary.read,
        });
        groupResults.push({ entries, lint: groupLint });
      }
      // One group: its result as is. Several groups: concatenate the
      // diagnostics and compute one score over the project entries of all
      // groups, the same population `runLint` scores for one group.
      let lintResult = groupResults[0].lint;
      if (groupResults.length > 1) {
        const all = groupResults.flatMap((g) => g.lint.diagnostics);
        const projectEntries = groupResults.flatMap((g) =>
          g.entries.filter((e) => !isCorpusEntry(e))
        );
        lintResult = {
          diagnostics: all,
          score: computeScoreRollup(all, projectEntries),
        };
      }

      let diagnostics = [...lintResult.diagnostics];
      if (options.strict) {
        diagnostics = diagnostics.map((d) =>
          d.severity === "warning" ? { ...d, severity: "error" as const } : d
        );
      }

      const hasErrors = diagnostics.some((d) => d.severity === "error");
      const hasWarnings = diagnostics.some((d) => d.severity === "warning");

      if (options.format === "json") {
        const output = { diagnostics, score: lintResult.score };
        console.log(JSON.stringify(output, null, 2));
      } else {
        for (const d of diagnostics) {
          const loc = d.location
            ? `${d.location.file}:${d.location.line}:${d.location.column}`
            : "";
          console.error(
            `${loc} ${d.severity} ${d.slug} [${d.code}]: ${d.message}`,
          );
        }
        const { bandCounts, mean } = lintResult.score.rollup;
        const { antiPatternNote } = lintResult.score;
        const bandSummary = [
          `${bandCounts["0"]} entries in band 0`,
          `${bandCounts["1-3"]} in 1-3`,
          `${bandCounts["4-7"]} in 4-7`,
          `${bandCounts["8-15"]} in 8-15`,
          `${bandCounts["16+"]} in 16+`,
        ].join(", ");
        console.error(`\nScore: ${bandSummary}. Mean: ${mean}.`);
        console.error(`Note: ${antiPatternNote}`);
      }

      if (hasErrors) {
        Deno.exit(1);
      } else if (hasWarnings) {
        Deno.exit(2);
      }
    },
  );

/**
 * Find and read the glossary files of a lint scope. A Markdown file is a
 * glossary when `isGlossaryDocument` says so; a file whose text holds no
 * `markspec:` directive is decided by its name alone, without a parse. Only
 * the text of the glossary files is kept, for `read`.
 */
async function glossaryReader() {
  const { detectDirectives, glossaryDocuments, isGlossaryDocument } =
    await import("../../core/mod.ts");
  const readText = (file: string) =>
    Deno.readTextFile(file).catch(() => undefined);
  const glossaryTexts = new Map<string, string>();
  return {
    async read(file: string) {
      const content = glossaryTexts.get(file) ?? await readText(file);
      return content === undefined ? undefined : { content, file };
    },
    async filesAmong(files: readonly string[]): Promise<string[]> {
      const glossaries: string[] = [];
      for (const file of files) {
        if (!file.toLowerCase().endsWith(".md")) continue;
        const content = await readText(file);
        if (content === undefined) continue;
        const directives = content.includes("markspec:")
          ? detectDirectives(content, { file })
          : [];
        if (!isGlossaryDocument(file, directives)) continue;
        glossaryTexts.set(file, content);
        glossaries.push(file);
      }
      return glossaries;
    },
    /** The glossaries among delivered files. The profile loader already read
     * them, after its symlink check, so they are not read again. */
    filesAmongDelivered(documents: readonly DeliveredText[]): string[] {
      const glossaries = glossaryDocuments(documents);
      for (const d of glossaries) glossaryTexts.set(d.file, d.content);
      return glossaries.map((d) => d.file);
    },
  };
}
