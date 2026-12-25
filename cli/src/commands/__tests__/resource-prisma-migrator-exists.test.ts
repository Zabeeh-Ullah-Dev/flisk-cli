import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

it("puts the migrator beside a resource with --path, and previews and prints where (#799)", () => {
  const root = createTempProject();
  const args = ["resource", "bar", "--feature", "prisma", "--path", "custom/bar", "--yes"];
  const preview = runFlisk([...args, "--dry-run"], { cwd: root });
  expect(preview.status).toBe(0);
  expect(preview.stdout).toContain("custom/bar-migrator/service.json");
  expect(existsSync(join(root, "custom"))).toBe(false);

  const result = runFlisk(args, { cwd: root });
  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/Prisma migrator: .*custom[\\/]bar-migrator/);
  expect(result.stdout).toContain("custom/bar-migrator is outside discovery.paths");
  expect(existsSync(join(root, "custom", "bar-migrator", "service.json"))).toBe(true);
  expect(existsSync(join(root, "services", "main", "bar-migrator"))).toBe(false);
});

it("gives no warning when discovery.paths covers both folders (#799)", () => {
  const root = createTempProject();
  const file = join(root, ".flisk", "project.json");
  const project = JSON.parse(readFileSync(file, "utf8"));
  project.discovery = { ...project.discovery, paths: ["backend/*"] };
  writeFileSync(file, JSON.stringify(project));

  const result = runFlisk(
    ["resource", "bar", "--feature", "prisma", "--path", "backend/bar", "--yes"],
    { cwd: root },
  );
  expect(result.status).toBe(0);
  expect(existsSync(join(root, "backend", "bar", "service.json"))).toBe(true);
  expect(existsSync(join(root, "backend", "bar-migrator", "service.json"))).toBe(true);
  expect(result.stdout).not.toContain("outside discovery.paths");
});

it("refuses a --path that is the migrator's own folder (#799)", () => {
  const root = createTempProject();
  const result = runFlisk(
    [
      "resource",
      "bar",
      "--feature",
      "prisma",
      "--path",
      "services/main/bar-migrator",
      "--yes",
      "--json",
    ],
    { cwd: root },
  );
  expect(result.status).toBe(1);
  expect(parseEnvelope(result.stdout).errors[0]?.message).toContain("bar-migrator");
  expect(existsSync(join(root, "services", "main", "bar-migrator"))).toBe(false);
});
