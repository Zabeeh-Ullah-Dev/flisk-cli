import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

it("refuses --feature prisma when <name>-migrator already exists (#799)", () => {
  const root = createTempProject();
  const first = runFlisk(["resource", "foo-migrator", "--type", "backend", "--yes", "--json"], {
    cwd: root,
  });
  expect(first.status).toBe(0);
  const manifest = join(root, "services", "main", "foo-migrator", "service.json");
  const before = readFileSync(manifest, "utf8");

  const result = runFlisk(["resource", "foo", "--feature", "prisma", "--yes", "--json"], {
    cwd: root,
  });
  expect(result.status).toBe(1);
  expect(parseEnvelope(result.stdout).errors[0]?.message).toContain("foo-migrator");
  expect(readFileSync(manifest, "utf8")).toBe(before);
  expect(existsSync(join(root, "services", "main", "foo"))).toBe(false);
});

it("still scaffolds the migrator for a new resource (#799)", () => {
  const root = createTempProject();
  const result = runFlisk(["resource", "bar", "--feature", "prisma", "--yes", "--json"], {
    cwd: root,
  });
  expect(result.status).toBe(0);
  const migrator = JSON.parse(
    readFileSync(join(root, "services", "main", "bar-migrator", "service.json"), "utf8"),
  );
  expect(migrator.appType).toBe("migrator");
});

it("reports the migrator location when --path moves the resource (#799)", () => {
  const root = createTempProject();
  const result = runFlisk(
    ["resource", "bar", "--feature", "prisma", "--path", "custom/bar", "--yes", "--json"],
    { cwd: root },
  );
  expect(result.status, result.stderr).toBe(0);
  const data = parseEnvelope(result.stdout).data;
  expect(data.path).toBe("custom/bar");
  expect(data.migrator).toEqual({ name: "bar-migrator", path: "services/main/bar-migrator" });
  expect(existsSync(join(root, "custom", "bar", "service.json"))).toBe(true);
  expect(existsSync(join(root, "services", "main", "bar-migrator", "service.json"))).toBe(true);
});

it("names the migrator location in plain success output (#799)", () => {
  const root = createTempProject();
  const result = runFlisk(
    ["resource", "bar", "--feature", "prisma", "--path", "custom/bar", "--yes"],
    { cwd: root },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("Migrator: bar-migrator at");
  expect(result.stdout).toContain(join(root, "services", "main", "bar-migrator"));
});

it("names the migrator location in a dry run (#799)", () => {
  const root = createTempProject();
  const result = runFlisk(
    [
      "resource",
      "bar",
      "--feature",
      "prisma",
      "--path",
      "custom/bar",
      "--yes",
      "--dry-run",
      "--json",
    ],
    { cwd: root },
  );
  expect(result.status, result.stderr).toBe(0);
  const data = parseEnvelope(result.stdout).data;
  expect(data.resource.migrator).toEqual({
    name: "bar-migrator",
    path: "services/main/bar-migrator",
  });
  expect(data.files.map((file: { path: string }) => file.path)).toContain(
    "services/main/bar-migrator/service.json",
  );
  expect(existsSync(join(root, "services", "main", "bar-migrator"))).toBe(false);
});
