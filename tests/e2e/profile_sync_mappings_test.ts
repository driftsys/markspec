import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { parse } from "@std/toml";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";
import { setupGitFixture } from "./helpers_git.ts";

const PROFILE_MANIFEST_PATH = "profiles/base/markspec.yaml";
const PROFILE_MAPPING_PATH = "profiles/base/sync/issues.yaml";
const PROJECT_MAPPING_PATH = ".markspec/sync/project-issues.yaml";
const PROJECT_LAYER = "schema: 1\nsystem: jira\n";
const TITLE_MAPPING = PROJECT_LAYER + `direction: bidirectional
identity: {external-id-scheme: jira}
attributes:
  - {markspec: Title, external: summary, locked: true}
`;
const PROFILE_MAPPING = TITLE_MAPPING +
  `  - {markspec: Status, external: status, locked: true}
  - {markspec: Labels, external: labels, locked: true}
`;

const PROJECT_FILES = {
  "project.yaml": "name: sync-demo\nversion: 0.1.0\n",
  ".markspec.yaml": "profiles:\n  - ./profiles/base\n",
  [PROFILE_MANIFEST_PATH]: `id: "@test/sync-base"
version: 1.0.0
markspec-schema: "1"
profile:
  attributes:
    - name: Status
      type: text
  sync:
    - path: sync/issues.yaml
`,
  [PROFILE_MAPPING_PATH]: PROFILE_MAPPING,
};

const BOUND_ENTRY = `- [STK_0001] A requirement

  The system shall respond within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEA
      External-id: jira:ABC-1
      Status: approved
      Labels: safety
`;

const PROFILE_MAPPING_LABEL = "@test/sync-base@1.0.0 sync/issues.yaml";
const PROJECT_MAPPING_LABEL = join(".markspec", "sync", "project-issues.yaml");

Deno.test("doctor: lists an effective profile-only mapping", async () => {
  const { code, stderr } = await markspec(["doctor"], PROJECT_FILES);
  assertEquals(code, 0, stderr);
  assertStringIncludes(
    stderr,
    `Sync mappings:\n  jira: ${PROFILE_MAPPING_LABEL}\n`,
  );
});

Deno.test("doctor: lists mapping sources from lowest to highest precedence", async () => {
  const project = {
    files: {
      ...PROJECT_FILES,
      [PROJECT_MAPPING_PATH]: PROJECT_LAYER,
    },
    cwd: "docs",
  };
  const text = await markspec(["doctor"], project);
  assertEquals(text.code, 0, text.stderr);
  assertStringIncludes(
    text.stderr,
    `Sync mappings:\n  jira: ${PROFILE_MAPPING_LABEL}, ${PROJECT_MAPPING_LABEL}\n`,
  );

  const json = await markspec(["doctor", "--format", "json"], project);
  assertEquals(json.code, 0, json.stderr);
  assertEquals(JSON.parse(json.stdout).syncMappings, [
    { system: "jira", sources: [PROFILE_MAPPING_LABEL, PROJECT_MAPPING_LABEL] },
  ]);
});

Deno.test("doctor: reads mappings from the lock root inside an excluded project", async () => {
  const project = {
    files: {
      ...PROJECT_FILES,
      ".markspec.yaml": `${
        PROJECT_FILES[".markspec.yaml"]
      }exclude:\n  - scratch/\n`,
      [PROJECT_MAPPING_PATH]: PROJECT_LAYER,
      "scratch/project.yaml": "name: scratch\nversion: 0.1.0\n",
      "scratch/.markspec.yaml": "profiles:\n  - ./profiles/base\n",
      [`scratch/${PROFILE_MANIFEST_PATH}`]:
        PROJECT_FILES[PROFILE_MANIFEST_PATH],
      [`scratch/${PROFILE_MAPPING_PATH}`]: "schema: [\n",
      "scratch/.markspec/sync/bad.yaml": "schema: [\n",
    },
    cwd: "scratch",
  };
  const lock = await markspecPersist(["lock"], project);
  try {
    assertEquals(lock.code, 0, lock.stderr);
    await Deno.stat(join(lock.dir, "markspec.lock"));

    const doctor = await markspecInDir(join(lock.dir, "scratch"), [
      "doctor",
      "--format",
      "json",
    ]);
    assertEquals(doctor.code, 0, doctor.stderr || doctor.stdout);
    const report = JSON.parse(doctor.stdout);
    assertEquals(report.lockfile.present, true);
    assertEquals(report.diagnostics, []);
    assertEquals(report.syncMappings, [
      {
        system: "jira",
        sources: [PROFILE_MAPPING_LABEL, PROJECT_MAPPING_LABEL],
      },
    ]);
  } finally {
    await Deno.remove(lock.dir, { recursive: true });
  }
});

Deno.test("doctor: skips cold Git profile mappings at the enclosing lock root", async () => {
  const fixtureDir = await Deno.makeTempDir();
  try {
    const fixture = await setupGitFixture({
      workspaceDir: fixtureDir,
      name: "profile",
      files: {
        [PROFILE_MANIFEST_PATH]: PROJECT_FILES[PROFILE_MANIFEST_PATH],
        [PROFILE_MAPPING_PATH]: PROFILE_MAPPING,
      },
      tag: "v1.0.0",
    });
    const gitignore = "build/\n";
    const run = await markspecPersist(["doctor", "--format", "json"], {
      files: {
        "project.yaml": PROJECT_FILES["project.yaml"],
        ".markspec.yaml": `profiles:
  - "git+${fixture.url}/profiles/base#${fixture.tag}"
exclude:
  - scratch/
`,
        ".gitignore": gitignore,
        [PROJECT_MAPPING_PATH]: TITLE_MAPPING,
        // An overlay that needs a profile base: not an error while the
        // profile is not cached.
        ".markspec/sync/doors.yaml": "schema: 1\nsystem: doors\n",
        "scratch/project.yaml": "name: scratch\nversion: 0.1.0\n",
      },
      cwd: "scratch",
      permissions: ["--allow-run=git", "--allow-env"],
    });
    try {
      await assertRejects(
        () => Deno.stat(join(run.dir, ".markspec/cache")),
        Deno.errors.NotFound,
      );
      assertEquals(
        await Deno.readTextFile(join(run.dir, ".gitignore")),
        gitignore,
      );

      const report = JSON.parse(run.stdout);
      assertEquals(report.project.name, "scratch");
      assertEquals(
        report.diagnostics.filter(({ code }: { code: string }) =>
          code.startsWith("MSL-S")
        ),
        [],
      );
      // The cache-miss note is information, not a health issue.
      assertEquals(run.code, 0, run.stderr);
      assertEquals(report.syncMappings, [
        { system: "jira", sources: [PROJECT_MAPPING_LABEL] },
      ]);
      assertEquals(
        report.diagnostics.find(({ code }: { code: string }) =>
          code === "sync-mappings-profile-not-cached"
        )?.severity,
        "info",
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  } finally {
    await Deno.remove(fixtureDir, { recursive: true });
  }
});

Deno.test("doctor: labels a shared mapping file by each layer's origin", async () => {
  const path = ".markspec/sync/jira.yaml";
  const { code, stdout, stderr } = await markspec([
    "doctor",
    "--format",
    "json",
  ], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml": "profiles:\n  - ./\n",
    "markspec.yaml": PROJECT_FILES[PROFILE_MANIFEST_PATH].replace(
      "sync/issues.yaml",
      path,
    ),
    [path]: PROFILE_MAPPING,
  });
  assertEquals(code, 0, stderr);
  assertEquals(JSON.parse(stdout).syncMappings, [{
    system: "jira",
    sources: [
      `@test/sync-base@1.0.0 ${path}`,
      join(".markspec", "sync", "jira.yaml"),
    ],
  }]);
});

for (
  const [severity, diagnosticCode, overlay, sources, message] of [
    [
      "error",
      "MSL-S001",
      "schema: [\n",
      [PROFILE_MAPPING_LABEL],
      "Malformed mapping.yaml",
    ],
    ["error", "MSL-S002", PROJECT_LAYER + "direction: outbound\n", [], "Title"],
    [
      "warning",
      "MSL-S007",
      PROJECT_LAYER + "attributes:\n  - {markspec: Missing, drop: true}\n",
      [PROFILE_MAPPING_LABEL, PROJECT_MAPPING_LABEL],
      "No inherited mapping row for 'Missing' to drop",
    ],
  ] as const
) {
  Deno.test(`doctor: reports ${diagnosticCode} in its health report and exits 2`, async () => {
    const files = {
      ...PROJECT_FILES,
      [PROJECT_MAPPING_PATH]: overlay,
    };
    const text = await markspec(["doctor"], files);
    assertEquals(text.code, 2, text.stderr);
    const listing = sources.length > 0
      ? `jira: ${sources.join(", ")}`
      : "(none)";
    assertStringIncludes(text.stderr, `Sync mappings:\n  ${listing}\n`);
    assertStringIncludes(text.stderr, `${severity}[${diagnosticCode}]:`);
    assertStringIncludes(text.stderr, PROJECT_MAPPING_LABEL);
    assertStringIncludes(text.stderr, message);

    const json = await markspec(["doctor", "--format", "json"], files);
    assertEquals(json.code, 2, json.stderr);
    const report = JSON.parse(json.stdout);
    assertEquals(
      report.syncMappings,
      sources.length > 0 ? [{ system: "jira", sources }] : [],
    );
    const issues = report.diagnostics.filter(
      (d: { code: string; message: string }) =>
        d.code === diagnosticCode && d.message.includes(message),
    );
    assertEquals(issues.length, 1, json.stdout);
    assertEquals(issues[0].severity, severity);
    assertStringIncludes(issues[0].message, PROJECT_MAPPING_LABEL);
    assertEquals(json.stderr.includes(diagnosticCode), false, json.stderr);
  });
}

Deno.test("doctor: reports an invalid profile mapping with its profile source", async () => {
  const { code, stdout, stderr } = await markspec([
    "doctor",
    "--format",
    "json",
  ], {
    ...PROJECT_FILES,
    [PROFILE_MAPPING_PATH]: PROJECT_LAYER,
  });
  assertEquals(code, 2, stderr || stdout);
  const report = JSON.parse(stdout);
  assertEquals(report.syncMappings, []);
  assertEquals(report.diagnostics, [{
    severity: "error",
    code: "MSL-S001",
    message:
      `${PROFILE_MAPPING_LABEL}: The lowest mapping layer requires a 'direction' field`,
  }]);
});

Deno.test("doctor: reports MSL-S020 when two systems write Title locally", async () => {
  const doorsPath = ".markspec/sync/doors.yaml";
  const { code, stdout, stderr } = await markspec([
    "doctor",
    "--format",
    "json",
  ], {
    ...PROJECT_FILES,
    [PROFILE_MAPPING_PATH]: TITLE_MAPPING,
    [doorsPath]: `schema: 1
system: doors
direction: inbound
identity: {external-id-scheme: doors}
attributes:
  - {markspec: Title, external: title}
`,
  });
  const report = JSON.parse(stdout);
  const issues = report.diagnostics.filter((d: { code: string }) =>
    d.code === "MSL-S020"
  );
  assertEquals(issues.length, 1, stdout);
  assertEquals(issues[0].severity, "error");
  assertStringIncludes(issues[0].message, "attribute 'Title'");
  assertEquals(code, 2, stderr || stdout);
  assertEquals(report.syncMappings, [
    { system: "jira", sources: [PROFILE_MAPPING_LABEL] },
    { system: "doors", sources: [join(".markspec", "sync", "doors.yaml")] },
  ]);
});

/** Read the only binding's locked attribute names from the CLI output file. */
async function lockedAttributes(dir: string): Promise<string[]> {
  const lock = parse(await Deno.readTextFile(join(dir, "markspec.lock"))) as {
    "bound-entry": {
      binding: { "locked-attributes": Record<string, string> }[];
    }[];
  };
  return Object.keys(
    lock["bound-entry"][0].binding[0]["locked-attributes"],
  ).sort();
}

Deno.test("lock: uses a sync mapping in a root-level Git profile", async () => {
  const fixtureDir = await Deno.makeTempDir();
  try {
    const fixture = await setupGitFixture({
      workspaceDir: fixtureDir,
      name: "root-profile",
      files: {
        "markspec.yaml": PROJECT_FILES[PROFILE_MANIFEST_PATH].replace(
          "sync/issues.yaml",
          "sync/jira.yaml",
        ),
        "sync/jira.yaml": PROFILE_MAPPING,
      },
      tag: "v1.0.0",
    });
    const run = await markspecPersist(["lock"], {
      files: {
        "project.yaml": PROJECT_FILES["project.yaml"],
        ".markspec.yaml":
          `profiles:\n  - "git+${fixture.url}#${fixture.tag}"\n`,
        "req.md": BOUND_ENTRY,
      },
      permissions: ["--allow-run=git", "--allow-env"],
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      assertEquals(await lockedAttributes(run.dir), [
        "Labels",
        "Status",
        "Title",
      ]);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  } finally {
    await Deno.remove(fixtureDir, { recursive: true });
  }
});

Deno.test("lock: a profile mapping binds an entry without a project mapping", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    assertEquals(await lockedAttributes(run.dir), [
      "Labels",
      "Status",
      "Title",
    ]);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock: a project overlay replaces, adds and drops profile rows", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER + `attributes:
  - {markspec: Title, external: title}
  - {markspec: Priority, external: priority, locked: true}
  - {markspec: Status, drop: true}
`,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    assertEquals(await lockedAttributes(run.dir), ["Labels", "Priority"]);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock: local write conflicts are checked on effective profile and folder rows", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    ".markspec/sync/doors.yaml": PROFILE_MAPPING.replaceAll("jira", "doors"),
  });
  try {
    assertEquals(run.code, 1, run.stderr);
    assertStringIncludes(run.stderr, "MSL-S020");
    const check = await markspecInDir(run.dir, ["check"]);
    assertEquals(check.code, 1, check.stderr);
    assertStringIncludes(check.stderr, "error[MSL-S020]:");
    const overlay = PROJECT_LAYER + `attributes:
  - {markspec: Title, drop: true}
  - {markspec: Status, drop: true}
  - {markspec: Labels, drop: true}
`;
    await Deno.writeTextFile(join(run.dir, PROJECT_MAPPING_PATH), overlay);
    const result = await markspecInDir(run.dir, ["lock"]);
    assertEquals(result.code, 0, result.stderr);
    const overridden = await markspecInDir(run.dir, ["check"]);
    assertEquals(overridden.code, 0, overridden.stderr);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

for (
  const [mapping, code, message] of [
    ["schema: [\n", "MSL-S001", ""],
    [
      PROFILE_MAPPING.replace("markspec: Status", "markspec: Undeclared"),
      "MSL-S006",
      "undeclared MarkSpec attribute 'Undeclared'",
    ],
  ]
) {
  Deno.test(`lock: reports ${code} once for an invalid profile mapping before writing`, async () => {
    const run = await markspecPersist(["lock"], {
      ...PROJECT_FILES,
      [PROFILE_MAPPING_PATH]: mapping,
      "req.md": BOUND_ENTRY,
    });
    try {
      for (
        const result of [
          run,
          await markspecInDir(run.dir, ["lock", "--check"]),
        ]
      ) {
        assertEquals(result.code, 1, result.stderr);
        const diagnostics = result.stderr.split("\n").filter((line) =>
          line.startsWith(`error: ${code}:`)
        );
        assertEquals(diagnostics.length, 1, result.stderr);
        assertStringIncludes(
          diagnostics[0],
          join(run.dir, PROFILE_MAPPING_PATH),
        );
        if (message) assertStringIncludes(diagnostics[0], message);
      }
      await assertRejects(
        () => Deno.stat(join(run.dir, "markspec.lock")),
        Deno.errors.NotFound,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });

  Deno.test(`check: reports ${code} for a delivered mapping only in project-wide mode`, async () => {
    const files = {
      ...PROJECT_FILES,
      [PROFILE_MAPPING_PATH]: mapping,
      "req.md": "# Requirements\n",
    };
    const result = await markspec(["check"], files);
    assertEquals(result.code, 1, result.stderr);
    assertStringIncludes(result.stderr, `error[${code}]:`);
    assertStringIncludes(
      result.stderr,
      join("profiles", "base", "sync", "issues.yaml"),
    );
    if (message) assertStringIncludes(result.stderr, message);

    const explicit = await markspec(["check", "req.md"], files);
    assertEquals(explicit.code, 0, explicit.stderr);
  });
}

Deno.test("check: skips the mapping gate when the profile delivers no sync mappings", async () => {
  // The gate runs only for a profile with `sync:`; two folder files that
  // declare one system are reported by `lock`, not by `check`.
  const files = {
    ...PROJECT_FILES,
    [PROFILE_MANIFEST_PATH]: PROJECT_FILES[PROFILE_MANIFEST_PATH].replace(
      "  sync:\n    - path: sync/issues.yaml\n",
      "",
    ),
    ".markspec/sync/a.yaml": PROFILE_MAPPING,
    ".markspec/sync/b.yaml": PROFILE_MAPPING,
    "req.md": "# Requirements\n",
  };
  const result = await markspec(["check"], files);
  assertEquals(result.code, 0, result.stderr);
  assertEquals(result.stderr.includes("MSL-S001"), false, result.stderr);

  const lock = await markspec(["lock"], files);
  assertEquals(lock.code, 1, lock.stderr);
  assertStringIncludes(lock.stderr, "MSL-S001");
});

Deno.test("check: reports a missing delivered mapping in JSON", async () => {
  const result = await markspec(["check", "--format", "json"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml": PROJECT_FILES[".markspec.yaml"],
    [PROFILE_MANIFEST_PATH]: PROJECT_FILES[PROFILE_MANIFEST_PATH],
  });
  assertEquals(result.code, 1, result.stderr);
  const diagnostics = JSON.parse(result.stdout);
  assertEquals(
    diagnostics.map(({ code }: { code: string }) => code),
    ["PROFILE-SYNC-001"],
  );
});

Deno.test("lock: rejects an unsafe profile mapping path before writing", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    [PROFILE_MANIFEST_PATH]: PROJECT_FILES[PROFILE_MANIFEST_PATH].replace(
      "sync/issues.yaml",
      "../x.yaml",
    ),
  });
  try {
    assertEquals(run.code, 1, run.stderr);
    assertStringIncludes(run.stderr, "PROFILE-SYNC-003");
    await assertRejects(
      () => Deno.stat(join(run.dir, "markspec.lock")),
      Deno.errors.NotFound,
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock --help: describes the --check lockfile write guarantee", async () => {
  const result = await markspec(["lock", "--help"]);
  assertEquals(result.code, 0, result.stderr);
  assertStringIncludes(result.stdout, "never writes markspec.lock");
});

Deno.test({
  name:
    "lock and check: reject a profile sync mapping symlink outside its package",
  ignore: Deno.build.os === "windows",
  async fn() {
    const run = await markspecPersist(["--version"], {
      ...PROJECT_FILES,
      "outside.yaml": PROFILE_MAPPING,
    });
    try {
      const path = join(run.dir, PROFILE_MAPPING_PATH);
      await Deno.remove(path);
      await Deno.symlink(join(run.dir, "outside.yaml"), path);
      const result = await markspecInDir(run.dir, ["lock"]);
      assertEquals(result.code, 1, result.stderr);
      const source = join(await Deno.realPath(run.dir), PROFILE_MAPPING_PATH);
      assertStringIncludes(
        result.stderr,
        `error: PROFILE-SYNC-005: ${source}:`,
      );
      const check = await markspecInDir(run.dir, ["check"]);
      assertEquals(check.code, 1, check.stderr);
      assertStringIncludes(check.stderr, "error[PROFILE-SYNC-005]:");
      await assertRejects(
        () => Deno.stat(join(run.dir, "markspec.lock")),
        Deno.errors.NotFound,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  },
});

Deno.test("sync status: lists a profile-only system by its declared name without a lockfile", async () => {
  const text = await markspec(["sync", "status"], PROJECT_FILES);
  assertEquals(text.code, 0, text.stderr);
  assertStringIncludes(text.stdout, "Systems: jira");
  const json = await markspec(
    ["sync", "status", "--format", "json"],
    PROJECT_FILES,
  );
  assertEquals(json.code, 0, json.stderr);
  assertEquals(JSON.parse(json.stdout).systems, ["jira"]);
});

Deno.test("sync status: filters the Systems list by system", async () => {
  const result = await markspec(["sync", "status", "jira"], {
    ...PROJECT_FILES,
    ".markspec/sync/doors.yaml": PROFILE_MAPPING.replaceAll("jira", "doors"),
  });
  assertEquals(result.code, 0, result.stderr);
  assertEquals(result.stdout.trim(), "Systems: jira");
});

Deno.test("sync status: exits 1 and reports an invalid effective mapping", async () => {
  const result = await markspec(["sync", "status"], {
    ...PROJECT_FILES,
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER + "direction: outbound\n",
  });
  assertEquals(result.code, 1, result.stderr);
  assertStringIncludes(result.stderr, "error: MSL-S002:");
  assertStringIncludes(result.stderr, "project-issues.yaml: Attribute 'Title'");
  assertEquals(result.stdout, "");
});

Deno.test("sync status: falls back to folder systems when npm cache lookup cannot read the environment", async () => {
  const result = await markspec(["sync", "status", "--format", "json"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml": 'profiles:\n  - "npm:@test/sync-base@1.0.0"\n',
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER +
      "attributes: [{markspec: Title, drop: true}]\n",
  });
  assertEquals(result.code, 0, result.stderr);
  assertEquals(JSON.parse(result.stdout).systems, ["jira"]);
  assertEquals(
    result.stderr.trim(),
    "note: profile mappings were not read (profile cache miss)",
  );
});

Deno.test("sync status: rejects a malformed folder mapping while a Git profile cache is cold", async () => {
  const result = await markspec(["sync", "status"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml":
      'profiles:\n  - "git+https://example.invalid/sync-profile.git#v1.0.0"\n',
    ".markspec/sync/bad.yaml": "schema: [\n",
  });
  assertStringIncludes(result.stderr, "profile mappings were not read");
  assertStringIncludes(result.stderr, "error: MSL-S001:");
  assertEquals(result.code, 1, result.stderr);
  assertEquals(result.stdout, "");
});

Deno.test("sync status: rejects duplicate folder systems while a Git profile cache is cold", async () => {
  const result = await markspec(["sync", "status"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml":
      'profiles:\n  - "git+https://example.invalid/sync-profile.git#v1.0.0"\n',
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER,
    ".markspec/sync/duplicate.yaml": PROJECT_LAYER,
  });
  assertEquals(result.code, 1, result.stderr);
  assertStringIncludes(result.stderr, "profile mappings were not read");
  assertEquals(result.stderr.match(/error: MSL-S001:/g)?.length, 1);
  assertStringIncludes(
    result.stderr,
    "project-issues.yaml: System 'jira' has more than one mapping",
  );
  assertEquals(result.stdout, "");
});

Deno.test("sync status: reads only folder systems while a Git profile cache is cold", async () => {
  const permissions = ["--allow-run=git", "--allow-env"];
  const fixtureDir = await Deno.makeTempDir();
  try {
    const fixture = await setupGitFixture({
      workspaceDir: fixtureDir,
      name: "profile",
      files: {
        [PROFILE_MANIFEST_PATH]: PROJECT_FILES[PROFILE_MANIFEST_PATH],
        [PROFILE_MAPPING_PATH]: PROFILE_MAPPING,
      },
      tag: "v1.0.0",
    });
    const args = ["sync", "status", "--format", "json"];
    const run = await markspecPersist(args, {
      files: {
        "project.yaml": PROJECT_FILES["project.yaml"],
        ".markspec.yaml":
          `profiles:\n  - "git+${fixture.url}/profiles/base#${fixture.tag}"\n`,
        ".gitignore": "build/\n",
        ".markspec/sync/local.yaml": `schema: 1
system: doors
direction: outbound
identity: {external-id-scheme: doors}
`,
      },
      permissions,
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      await assertRejects(
        () => Deno.stat(join(run.dir, ".markspec/cache")),
        Deno.errors.NotFound,
      );
      assertEquals(
        await Deno.readTextFile(join(run.dir, ".gitignore")),
        "build/\n",
      );
      assertEquals(JSON.parse(run.stdout).systems, ["doors"]);
      assertEquals(run.stderr.trim().split("\n").length, 1, run.stderr);
      assertStringIncludes(run.stderr, "profile mappings were not read");

      const lock = await markspecInDir(run.dir, ["lock"], permissions);
      assertEquals(lock.code, 0, lock.stderr);
      const before = await Deno.readTextFile(join(run.dir, ".gitignore"));
      const warm = await markspecInDir(run.dir, args);
      assertEquals(warm.code, 0, warm.stderr);
      assertEquals(JSON.parse(warm.stdout).systems, ["jira", "doors"]);
      assertEquals(warm.stderr, "");
      assertEquals(
        await Deno.readTextFile(join(run.dir, ".gitignore")),
        before,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  } finally {
    await Deno.remove(fixtureDir, { recursive: true });
  }
});

Deno.test("sync log: discovers a log for a profile-only system", async () => {
  const entry = {
    ts: "2026-11-01T10:00:00Z",
    op: "push",
    entryId: "01HGW2Q8MNP3RSTVWXYZABCDEA",
    displayId: "STK_0001",
    externalId: "ABC-1",
    direction: "outbound",
    attrsChanged: ["Title"],
    remoteStateBefore: "ahead",
    remoteStateAfter: "ok",
    actor: "test",
  };
  const result = await markspec(["sync", "log", "--format", "json"], {
    ...PROJECT_FILES,
    ".markspec/sync/jira/log.ndjson": JSON.stringify(entry) + "\n",
  });
  assertEquals(result.code, 0, result.stderr);
  assertEquals(JSON.parse(result.stdout).entries, [entry]);
});

Deno.test("compile --frozen: resolves an external ID using a profile-only mapping", async (t) => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const args = ["compile", "--frozen", "--format", "json", "req.md"];
    await t.step(
      "compiles with the locked profile and its mapping",
      async () => {
        const result = await markspecInDir(run.dir, args);
        assertEquals(result.code, 0, result.stderr);
        assertEquals(result.stderr.includes("MSL-S021"), false, result.stderr);
        assertEquals(
          JSON.parse(result.stdout).entries.STK_0001.displayId,
          "STK_0001",
        );
      },
    );

    await t.step(
      "reports only the unmapped binding and still emits the entry",
      async () => {
        await Deno.writeTextFile(
          join(run.dir, "req.md"),
          BOUND_ENTRY.replace(
            "jira:ABC-1",
            "jira:ABC-1\n      External-id: doors:ABC-1",
          ),
        );
        const result = await markspecInDir(run.dir, args);
        assertEquals(result.code, 0, result.stderr);
        const diagnostics = result.stderr.split("\n").filter((line) =>
          line.startsWith("error: MSL-S021:")
        );
        assertEquals(diagnostics.length, 1, result.stderr);
        assertStringIncludes(
          diagnostics[0],
          "External-id scheme 'doors' on entry 'STK_0001'",
        );
        assertEquals(
          JSON.parse(result.stdout).entries.STK_0001.displayId,
          "STK_0001",
        );
      },
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock --check and compile --frozen accept a partial project overlay on a profile mapping", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER + `attributes:
  - {markspec: Labels, drop: true}
  - {markspec: Missing, drop: true}
`,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    for (
      const result of [
        run,
        await markspecInDir(run.dir, ["lock", "--check"]),
        await markspecInDir(run.dir, ["compile", "--frozen", "req.md"]),
      ]
    ) {
      assertEquals(result.code, 0, result.stderr);
      assertEquals(result.stderr.match(/warning: MSL-S007:/g)?.length, 1);
      assertEquals(result.stderr.includes("error:"), false, result.stderr);
    }
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("doctor: reports a malformed mapping once when it is both a root profile file and a folder layer", async () => {
  const { code, stderr } = await markspec(["doctor"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml": "profiles:\n  - ./\n",
    "markspec.yaml": `id: "@test/root"
version: 1.0.0
markspec-schema: "1"
profile:
  sync:
    - path: .markspec/sync/jira.yaml
`,
    ".markspec/sync/jira.yaml": "schema: [\n",
  });
  assertEquals(code, 2, stderr);
  assertEquals(stderr.match(/MSL-S001/g)?.length, 1, stderr);
});

Deno.test("compile --frozen: leaves out a profile mapping layer that reports MSL-S006", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    await Deno.writeTextFile(
      join(run.dir, PROFILE_MAPPING_PATH),
      PROFILE_MAPPING.replace("markspec: Status", "markspec: Undeclared"),
    );
    const result = await markspecInDir(run.dir, [
      "compile",
      "--frozen",
      "--format",
      "json",
      "req.md",
    ]);
    assertEquals(
      result.stderr.split("\n").filter((l) => l.includes("MSL-S006")).length,
      1,
      result.stderr,
    );
    // The invalid layer is not used, so the `jira` scheme has no mapping.
    assertStringIncludes(
      result.stderr,
      "MSL-S021: External-id scheme 'jira' on entry 'STK_0001'",
    );
    assertEquals(result.code, 0, result.stderr);
    assertEquals(
      JSON.parse(result.stdout).entries.STK_0001.displayId,
      "STK_0001",
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("sync log: lists a mapped system that never logged a run", async () => {
  const json = await markspec(
    ["sync", "log", "--format", "json"],
    PROJECT_FILES,
  );
  assertEquals(json.code, 0, json.stderr);
  assertEquals(JSON.parse(json.stdout).systems, ["jira"]);
  assertEquals(JSON.parse(json.stdout).entries, []);

  const text = await markspec(["sync", "log"], PROJECT_FILES);
  assertEquals(text.code, 0, text.stderr);
  assertEquals(text.stdout, "jira: no runs are logged\n");
});

Deno.test("sync log: lists a logged system without a mapping next to a mapped one", async () => {
  const entry = {
    ts: "2026-11-01T10:00:00Z",
    op: "push",
    entryId: "01HGW2Q8MNP3RSTVWXYZABCDEA",
    displayId: "STK_0001",
    externalId: "ABC-1",
    direction: "outbound",
    attrsChanged: ["Title"],
    remoteStateBefore: "ahead",
    remoteStateAfter: "ok",
    actor: "test",
  };
  const result = await markspec(["sync", "log", "--format", "json"], {
    ...PROJECT_FILES,
    ".markspec/sync/legacy/log.ndjson": JSON.stringify(entry) + "\n",
  });
  assertEquals(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assertEquals(output.systems, ["jira", "legacy"]);
  assertEquals(output.entries, [entry]);
});

const SHARED_PATH = ".markspec/sync/jira.yaml";
const SHARED_FILES = {
  "project.yaml": PROJECT_FILES["project.yaml"],
  ".markspec.yaml": "profiles:\n  - ./\n",
  "markspec.yaml": PROJECT_FILES[PROFILE_MANIFEST_PATH].replace(
    "sync/issues.yaml",
    SHARED_PATH,
  ),
  [SHARED_PATH]: PROFILE_MAPPING,
  "req.md": BOUND_ENTRY,
};
const UNDECLARED_MAPPING = PROFILE_MAPPING.replace(
  "markspec: Status",
  "markspec: Undeclared",
);

Deno.test("compile --frozen: leaves out a shared root-profile and folder file that reports MSL-S006", async () => {
  const run = await markspecPersist(["lock"], SHARED_FILES);
  try {
    assertEquals(run.code, 0, run.stderr);
    await Deno.writeTextFile(join(run.dir, SHARED_PATH), UNDECLARED_MAPPING);
    const result = await markspecInDir(run.dir, [
      "compile",
      "--frozen",
      "--format",
      "json",
      "req.md",
    ]);
    assertEquals(
      result.stderr.split("\n").filter((l) => l.includes("MSL-S006")).length,
      1,
      result.stderr,
    );
    assertStringIncludes(
      result.stderr,
      "MSL-S021: External-id scheme 'jira' on entry 'STK_0001'",
    );
    assertEquals(result.code, 0, result.stderr);
    assertEquals(
      JSON.parse(result.stdout).entries.STK_0001.displayId,
      "STK_0001",
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("doctor: still reports MSL-S006 for a shared root-profile and folder file", async () => {
  const { stderr } = await markspec(["doctor"], {
    ...SHARED_FILES,
    [SHARED_PATH]: UNDECLARED_MAPPING,
  });
  assertEquals(stderr.match(/MSL-S006/g)?.length, 1, stderr);
  // The drop is opt-in: `doctor` keeps the layers and still lists the system.
  assertStringIncludes(stderr, "Sync mappings:\n  jira:");
});

const LOG_ENTRY = {
  ts: "2026-11-01T10:00:00Z",
  op: "push",
  entryId: "01HGW2Q8MNP3RSTVWXYZABCDEA",
  displayId: "STK_0001",
  externalId: "ABC-1",
  direction: "outbound",
  attrsChanged: ["Title"],
  remoteStateBefore: "ahead",
  remoteStateAfter: "ok",
  actor: "test",
};

Deno.test("sync log: text output does not mark a mapped system that has runs", async () => {
  const result = await markspec(["sync", "log"], {
    ...PROJECT_FILES,
    ".markspec/sync/jira/log.ndjson": JSON.stringify(LOG_ENTRY) + "\n",
  });
  assertEquals(result.code, 0, result.stderr);
  assertEquals(result.stdout.includes("no runs are logged"), false);
  assertStringIncludes(result.stdout, "STK_0001");
});

Deno.test("sync log: an explicit system does not load the effective mappings", async () => {
  const files = {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml": "profiles:\n  - ./profiles/missing\n",
  };
  const json = await markspec(
    ["sync", "log", "jira", "--format", "json"],
    files,
  );
  assertEquals(json.code, 0, json.stderr);
  const output = JSON.parse(json.stdout);
  assertEquals(output.systems, ["jira"]);
  assertEquals(output.entries, []);
  const text = await markspec(["sync", "log", "jira"], files);
  assertEquals(text.code, 0, text.stderr);
  assertEquals(text.stdout, "jira: no runs are logged\n");
});

Deno.test("sync log: a directory with only cache data is not a logged system", async () => {
  const files = {
    ...PROJECT_FILES,
    ".markspec/sync/stale/cache/x.json": "{}\n",
  };
  const json = await markspec(["sync", "log", "--format", "json"], files);
  assertEquals(json.code, 0, json.stderr);
  assertEquals(JSON.parse(json.stdout).systems, ["jira"]);
  const text = await markspec(["sync", "log"], files);
  assertEquals(text.code, 0, text.stderr);
  assertEquals(text.stdout, "jira: no runs are logged\n");
});

Deno.test("sync log: lists mapped and logged systems in sorted order", async () => {
  const result = await markspec(["sync", "log", "--format", "json"], {
    ...PROJECT_FILES,
    ".markspec/sync/zeta/log.ndjson": JSON.stringify(LOG_ENTRY) + "\n",
    ".markspec/sync/alpha/log.ndjson": JSON.stringify(LOG_ENTRY) + "\n",
  });
  assertEquals(JSON.parse(result.stdout).systems, ["alpha", "jira", "zeta"]);
});

Deno.test("compile --frozen: keeps a valid mapping file next to a dropped invalid one", async () => {
  const files = {
    ...SHARED_FILES,
    ".markspec/sync/github.yaml": `schema: 1
system: github
direction: outbound
identity: {external-id-scheme: github}
attributes:
  - {markspec: Title, external: name}
`,
    "req.md": BOUND_ENTRY.replace(
      "External-id: jira:ABC-1",
      "External-id: jira:ABC-1\n      External-id: github:ABC-1",
    ),
  };
  const run = await markspecPersist(["lock"], files);
  try {
    assertEquals(run.code, 0, run.stderr);
    await Deno.writeTextFile(join(run.dir, SHARED_PATH), UNDECLARED_MAPPING);
    const result = await markspecInDir(run.dir, [
      "compile",
      "--frozen",
      "--format",
      "json",
      "req.md",
    ]);
    assertEquals(result.code, 0, result.stderr);
    assertEquals(
      result.stderr.split("\n").filter((l) => l.includes("MSL-S006")).length,
      1,
      result.stderr,
    );
    // The invalid `jira` file is left out; the valid `github` file is used.
    assertStringIncludes(result.stderr, "External-id scheme 'jira'");
    assertEquals(result.stderr.includes("scheme 'github'"), false);
    assertEquals(
      JSON.parse(result.stdout).entries.STK_0001.displayId,
      "STK_0001",
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});
