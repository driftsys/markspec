/**
 * @module core
 *
 * Core library for MarkSpec — parser, validator, ID graph,
 * traceability, and all output formats (JSON, ReqIF, CSV, PDF).
 *
 * This is the library boundary. Everything outside core/ imports
 * from core/mod.ts, never from internal paths.
 */

export const VERSION = "0.15.0";

export { DISPLAY_ID_CHAR_RE, DISPLAY_ID_TOKEN_RE } from "./util/display_id.ts";

// Model types
export {
  ConfigError,
  CORE_DISCIPLINE_REGISTRY,
  CORE_KINDS,
  CORE_RELATIONS,
  CORE_SCHEMA_VERSION,
  DEFAULT_PROJECT_CONFIG,
  descendantsOf,
  emittableEntries,
  formatEntryOrigin,
  isCorpusEntry,
  isUpstreamEntry,
  KNOWN_LINK_KINDS,
  LOCK_EXTRA_INVERSE_KEYS,
  makeDisplayId,
  makeUlid,
  MIXED_DISCIPLINE,
  PALETTE_HUES,
  profileTypedKeys,
  relationLocatorMode,
  sameOriginSource,
  trimProfileTypedValues,
} from "./model/mod.ts";
export type {
  Attribute,
  BodyToken,
  BodyTokenKind,
  Caption,
  CaptionConventions,
  CaptionPosition,
  ConfigFieldError,
  Criterion,
  DeliveredDocument,
  DeliveredSyncMapping,
  Diagnostic,
  Directive,
  Discipline,
  DisciplineRegistry,
  DisplayId,
  EarsTrigger,
  EffectiveProfile,
  EffectiveTypeDef,
  EntityRefConvention,
  Entry,
  EntryOrigin,
  EntryShape,
  EntrySource,
  ExtractorRule,
  InlineRef,
  KindDecl,
  LabelConcern,
  LabelConcernKind,
  LabelValue,
  Link,
  LinkKind,
  LoadedProfile,
  ModalCase,
  PaletteHue,
  ProfileChain,
  ProfileConvention,
  ProjectConfig,
  ProjectRef,
  ProvenancedMap,
  ProvenancedMapEntry,
  ProvenancedValue,
  RelationDef,
  Severity,
  SourceLocation,
  SyncMappingDecl,
  Ulid,
} from "./model/mod.ts";

// AST (canonical body-AST — spec docs/specs/markspec-core-data-model.md §2)
// SourceRange is body-relative (no `file`); use SourceLocation for file-absolute positions.
export { loadGherkin } from "./gherkin/load.ts";
export { featureFileLine } from "./gherkin/position.ts";
export {
  scenarioProcedure,
  stepRoles,
  unplacedStepLabels,
} from "./gherkin/procedure.ts";
export type {
  ProcedureStep,
  ProcedureStepRef,
  ScenarioProcedure,
  StepRole,
} from "./gherkin/procedure.ts";
export type {
  ExamplesAst,
  FeatureAst,
  GherkinComment,
  ScenarioAst,
  SectionAst,
  StepAst,
  StepKeyword,
} from "./gherkin/types.ts";
export { astEquivalent } from "./ast/equivalence.ts";
export { normalizeBodyAst } from "./ast/normalize.ts";
export { render } from "./ast/render.ts";
export type {
  AdmonitionKind,
  BlockquoteNode,
  BodyBlock,
  CaptionNode,
  CodeNode,
  DefinitionListNode,
  DefinitionPair,
  FeatureNode,
  FigureNode,
  InlineContent,
  ListItemNode,
  ListNode,
  MathNode,
  NoteNode,
  ParagraphNode,
  SourceRange,
  TableNode,
  UnknownNode,
} from "./ast/nodes.ts";

// Config
export {
  discoverProjectRoot,
  loadConfig,
  parseProjectConfig,
} from "./config/mod.ts";
export type { LoadConfigResult, ReadFile } from "./config/mod.ts";

export {
  addProfileSpecifier,
  DEFAULT_TOOL_CONFIG,
  discoverMarkspecRoot,
  effectiveFrontMatterKeys,
  loadToolConfig,
  MARKSPEC_YAML_FILENAME,
  parseMarkspecYaml,
  readMarkspecYaml,
} from "./config/markspec.ts";
export type {
  MarkspecYaml,
  ParseMarkspecYamlResult,
  ToolConfig,
} from "./config/markspec.ts";

export {
  createEditorConfigResolver,
  DEFAULT_MARKDOWN_LINE_WIDTH,
  resolveEditorConfigStyle,
} from "./config/editorconfig.ts";
export type {
  EditorConfigResolver,
  EditorConfigStyle,
} from "./config/editorconfig.ts";

// Profile system (ADR-008)
export { extendsTransitively } from "./profile/discipline_mode.ts";
export {
  computeCacheKey,
  computeCacheLocation,
  defaultAppendFile,
  defaultRunGit,
  ensureCacheGitignored,
  loadChain,
  loadProfileForCommand,
  mergeChain,
  parseManifest,
  resolveEntryColor,
  resolveGitSpecifier,
  resolveLocalSpecifier,
} from "./profile/mod.ts";
export type {
  AppendFile,
  CacheLocation,
  GitCacheKeyInput,
  LoadChainOptions,
  LoadChainResult,
  LoadProfileForCommandResult,
  MergeResult,
  ParseManifestResult,
  ResolvedProfileSource,
  ResolveGitOptions,
  RunGit,
  RunGitResult,
} from "./profile/mod.ts";

export { buildEffectiveDisciplineRegistry } from "./profile/mod.ts";
export { inferDisciplineMode, resolveDisciplineMode } from "./profile/mod.ts";
// DisciplineMode type already re-exported via Task 2.
export {
  firstFreeDisplayIdNumber,
  formatDisplayId,
  hasScopePlaceholder,
  highestDisplayIdNumber,
  inferDisplayIdScope,
  isValidScope,
  padDisplayIdNumber,
  parseDisplayIdPattern,
  parseScopeSlot,
  scopeTemplateText,
  SEGMENT_CLASS,
  substituteScope,
  validateDisplayIdPattern,
} from "./profile/mod.ts";
export type {
  DisplayIdPatternShape,
  DisplayIdPatternValidation,
  ScopeSlot,
  ScopeTemplateText,
} from "./profile/mod.ts";

export {
  entryMatchesTargets,
  filterEntriesByTraceTargets,
  targetsForRelation,
} from "./profile/mod.ts";

export { buildProfileIntrospection } from "./profile/mod.ts";
export type {
  AttributeDetail,
  ConventionDetail,
  LabelConcernDetail,
  ProfileElementDetail,
  ProfileElementKind,
  ProfileElementRef,
  ProfileIntrospection,
  ProfileOverview,
  ProvenancedDescription,
  RelationDetail,
  TypeDetail,
} from "./profile/mod.ts";

// Delivered corpus loader
export {
  buildCorpusIndex,
  corpusOriginLabel,
  deliveredPathIsContained,
  loadDeliveredCorpus,
} from "./profile/delivered.ts";
export type {
  DeliveredText,
  LoadDeliveredCorpusResult,
  RealPath,
} from "./profile/delivered.ts";

// Parser
export {
  detectCaptions,
  detectDirectives,
  detectInlineRefs,
  isSupportedExtension,
  loadGrammar,
  parse,
  parseFile,
  parseSource,
} from "./parser/mod.ts";
export {
  applyDefaultAttributes,
  effectiveAttributeRows,
  formatInheritedSource,
} from "./defaults/mod.ts";
export { effectiveEntryLookup } from "./model/default_attributes.ts";
export type {
  DefaultAttributeOptions,
  DefaultAttributeSources,
  EffectiveAttributeRow,
  InheritedAttribute,
  InheritedSource,
} from "./defaults/mod.ts";
export { classifyDisciplineDefaults } from "./compiler/discipline_classifier.ts";
export { frontMatterDefaults, stripFrontMatter } from "./parser/frontmatter.ts";
export {
  findIdLikeIndex,
  findIdLikeLine,
  parseAttributeLine,
} from "./parser/attributes.ts";
export type {
  DetectCaptionsOptions,
  DetectDirectivesOptions,
  DetectInlineRefsOptions,
  DocCommentBlockMeta,
  LanguageDocCommentSpec,
  LineMap,
  ParseFileResult,
  ParseOptions,
  ParseSourceOptions,
  ParseSourceResult,
  SupportedLanguage,
} from "./parser/mod.ts";

export {
  FEATURE_HEADER_START_RE,
  featureHeaderRunEnd,
} from "./parser/feature_file.ts";

// Formatter
export { findAttributeBlockRange, format } from "./formatter/mod.ts";
export {
  formatFeatureFile,
  formatFeatureText,
} from "./formatter/feature_file.ts";
export type { FeatureFormatResult } from "./formatter/feature_file.ts";
export type { FormatOptions, FormatResult } from "./formatter/mod.ts";
export { readEntryBody, replaceEntryBody } from "./formatter/entry_body.ts";
export type {
  EntryBodyEdit,
  EntryBodyRefusal,
} from "./formatter/entry_body.ts";
export {
  loadMarkdownFormatter,
  MARKSPEC_MARKDOWN_GLOBAL_CONFIG,
  MARKSPEC_MARKDOWN_PLUGIN_CONFIG,
} from "./formatter/dprint.ts";
export type { ProseFormatOptions, ProseFormatter } from "./formatter/dprint.ts";

// Validator
export {
  applyCorpusPostPass,
  attributeCorpusDiagnostics,
  classifyEntriesStage,
  classifyEntry,
  compileDisplayIdPattern,
  detectCorpusCollisions,
  displayIdScope,
  displayIdScopeFilter,
  displayIdScopesInUse,
  effectiveScope,
  effectiveTraceRules,
  glossaryDocuments,
  isGlossaryDocument,
  matchesAnyTarget,
  normalizeListValues,
  repeatableAttributeValues,
  runPipeline,
  validate,
  validateAttributesForEntry,
  validateListingDocuments,
  validateTraceabilityForEntry,
  validateValue,
} from "./validator/mod.ts";
export type {
  ClassifyResult,
  ClassifyStageResult,
  CorpusCollisionResult,
  EffectiveAttrScope,
  ListingFileContext,
  ListingKind,
  PipelineOptions,
  PipelineResult,
  ValidateResult,
  ValueValidator,
} from "./validator/mod.ts";

// Compiler
export {
  compile,
  generateInverses,
  serializeCompileResult,
} from "./compiler/mod.ts";
export type {
  CompileOptions,
  CompileResult,
  GenerateInversesResult,
  SerializedCompileResult,
  SerializedEntry,
  SerializedTypeRegistry,
} from "./compiler/mod.ts";
export { buildManifest } from "./compiler/manifest.ts";
export type {
  ManifestEdgesBlock,
  ManifestEntriesBlock,
  ManifestJson,
} from "./compiler/manifest.ts";
export {
  buildEdgesNdjson,
  buildEntriesNdjson,
  indexToJson,
} from "./compiler/ndjson_writer.ts";
export type {
  EntriesNdjsonResult,
  EntryOffset,
} from "./compiler/ndjson_writer.ts";

// Reporter
export { report } from "./reporter/mod.ts";
export type {
  ReportFormat,
  ReportKind,
  ReportOptions,
} from "./reporter/mod.ts";

// Lint (prose-analysis)
export {
  ANTI_PATTERN_NOTE,
  computeScoreRollup,
  isProseScope,
  runLint,
} from "./lint/mod.ts";
export type {
  EntryScore,
  LintDiagnostic,
  LintOptions,
  LintResult,
  RuleContribution,
  ScoreRollup,
} from "./lint/mod.ts";

export * as typl from "./typl/mod.ts";

export {
  uxilDeclaringTypes,
  validateUxilFamily,
} from "./validator/uxil_family.ts";
export { validateLocators } from "./validator/locators.ts";
export { checkFeatureParse } from "./validator/feature_parse.ts";
export { checkProcedureSteps } from "./validator/procedure.ts";
export { checkBlockRoles } from "./validator/block_role.ts";
export { type BlockRole, blockRole } from "./gherkin/role.ts";
export * as uxil from "./uxil/mod.ts";

// ── Lockfile (ADR-022) ───────────────────────────────────────────────────
export {
  canonicalEdgeJson,
  checkDrift,
  compileAcquiredTree,
  dependencyPinAssurance,
  deriveUpstreamId,
  detectOfflineEdgeDrift,
  extractEdgeLedger,
  extractEdgeQuads,
  formatEdgeDriftMessage,
  hashCanonicalEdges,
  isBelowFloor,
  LOCKFILE_SCHEMA_VERSION,
  parseLockfile,
  parseLsRemote,
  resolveBoundEntries,
  resolveIntent,
  resolveProfileChain,
  resolveProjectDependencies,
  resolveProjectReferences,
  resolveReferences,
  resolveUpstreams,
  serializeLockfile,
  sha256Bytes,
  sha256String,
  upstreamCacheRoot,
  verifyUpstreamCache,
} from "./lock/mod.ts";
export type {
  AcquireCompileIO,
  BoundEntry as LockBoundEntry,
  BoundEntryBinding as LockBinding,
  CompiledSnapshot,
  EdgeQuad,
  FetchUrl,
  GeneratedCache,
  GitIO,
  GitRef,
  LockedAttributes,
  LockEdge,
  Lockfile,
  LockfileMeta,
  LockfileToolchain,
  OfflineEdgeDrift,
  ParseLockfileResult,
  ReadFile as LockReadFile,
  RefList,
  ResolvedBoundEntry,
  ResolvedIntent,
  ResolvedProfile,
  ResolvedReference,
  ResolvedUpstreams,
  ResolveProjectDependenciesOptions,
  ResolveProjectDependenciesResult,
  ResolveProjectReferencesOptions,
  ResolveProjectReferencesResult,
  ResolveUpstreamsOptions,
  Upstream,
  UpstreamDependency,
  UpstreamDepsIO,
  UpstreamProfile,
  UpstreamReference,
  UpstreamRefsIO,
  UpstreamRegistry,
} from "./lock/mod.ts";

// ── Trace-reference canonicalisation + heal (issue #593, Slice 4) ────────
export {
  buildRefIndex,
  canonicalizeRefs,
  TRACE_ATTRIBUTE_KEYS,
} from "./refs/mod.ts";
export type { RefIndex } from "./refs/mod.ts";
export {
  normalizeLocator,
  parseTraceValue,
  referenceTokens,
  splitTraceValues,
} from "./refs/split.ts";
export type { ParsedTraceValue } from "./refs/split.ts";

export { buildCriteria, scanScenarioNames } from "./criteria/scenarios.ts";

// ── Composite-`check` gate stages (ADR-027, #659) ─────────────────────────
export { fmtDriftGate, lockfileDriftGate, proseLintGate } from "./gates/mod.ts";

// ── Fenced-code-block detection (#668/#679/#680) ──────────────────────────
export {
  FENCE_RE,
  fencedCodeLines,
  isLineFenced,
  walkProseLines,
} from "./util/fence.ts";
export type { ProseLineCallback } from "./util/fence.ts";
export { isUnsafeRelPath } from "./util/paths.ts";

// ── External sync model (ADR-022) ────────────────────────────────────────
export { loadProfileSyncMappings } from "./profile/sync_mappings.ts";
export type { LoadProfileSyncMappingsResult } from "./profile/sync_mappings.ts";
export {
  aggregateStatusByState,
  encodeLogLine,
  inferLockedAttributes,
  mergeMappingLayers,
  parseLogLine,
  parseMapping,
  parseMappingLayer,
  validateMappings,
} from "./sync/mod.ts";
export type {
  AttributeMapping,
  AttributeMappingLayer,
  BoundEntryStatus,
  ConflictPolicy,
  Direction as SyncDirection,
  Mapping,
  MappingLayer,
  MergeMappingLayersResult,
  ParseMappingLayerResult,
  ParseMappingResult,
  RemoteState,
  SyncLogEntry,
} from "./sync/mod.ts";

// ── Self-upgrade ─────────────────────────────────────────────────────────
export {
  type Arch as SelfUpgradeArch,
  assertTrustedReleaseUrl,
  classifyInstallPath,
  type ClassifyResult as SelfUpgradeClassifyResult,
  compareVersions,
  type Comparison,
  DEFAULT_RELEASES_API,
  DEFAULT_RELEASES_DOWNLOAD_BASE,
  detectTarget,
  type InstallSource,
  type Os as SelfUpgradeOs,
  parseSha256Line,
  type Platform as SelfUpgradePlatform,
  platformFromBuild,
  type ReleaseAssets,
  releaseAssets,
  type ReleaseEndpoints,
  type ResolveEndpointsInput,
  resolveReleaseEndpoints,
  type Target as SelfUpgradeTarget,
} from "./self_upgrade/mod.ts";

// ── Gitignore-aware project file discovery ───────────────────────────────
export {
  discoverFiles,
  FEATURE_EXTENSIONS,
  isDiscoverable,
  isIgnored,
  MARKDOWN_EXTENSIONS,
  parseGitignore,
  RELEVANT_EXTENSIONS,
  SOURCE_EXTENSIONS,
} from "./discovery/mod.ts";
export type {
  DiscoverOptions,
  DiscoveryDirEntry,
  DiscoveryIO,
  GitignoreRule,
} from "./discovery/mod.ts";
export {
  createProjectRootResolver,
  crossesGitTop,
  discoverProjectRoots,
  findNestedProjectRoots,
  isWithin,
  nearestRoot,
  resolveConfigRoot,
} from "./discovery/projects.ts";
export type {
  ProjectDiscoveryOptions,
  ProjectRootResolver,
} from "./discovery/projects.ts";

// ── Project-entry collection (discover + parse → Entry[]) ────────────────
export {
  collectProjectEntries,
  UnreadableProjectFileError,
} from "./collect/mod.ts";
export type { CollectOptions } from "./collect/mod.ts";

// ── Compiled-snapshot deserialization (federated upstream, slice 1) ──────
export {
  checkSnapshotSchema,
  deserializeEntry,
  extractSerializedEntries,
} from "./compiler/deserialize.ts";
export type { ExtractedEntries } from "./compiler/deserialize.ts";

// ── Upstream corpus loader (federated upstream, slice 1) ─────────────────
export { loadUpstreamCorpus } from "./upstream/mod.ts";
export type {
  LoadUpstreamCorpusResult,
  UpstreamSnapshotRef,
} from "./upstream/mod.ts";

// ── Lockfile → upstream-snapshot-ref mapping (federated upstream, slice 4) ──
export { upstreamRefsFromLockfile } from "./upstream/refs.ts";

// ── Shared lockfile → upstream-corpus hydration (#771) ──────────────────
export { loadProjectUpstreams } from "./upstream/project.ts";
