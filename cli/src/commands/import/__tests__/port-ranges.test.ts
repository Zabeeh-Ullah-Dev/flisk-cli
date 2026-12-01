// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createTempDir, RANGED_COMPOSE } from "../../../test-support/index.js";
import {
  type ComposePortRange,
  parseComposePortRanges,
  syncImportedPortRanges,
} from "../port-ranges.js";
import { portRangeFindings } from "../summary.js";

const byService = (ranges: ComposePortRange[]): Record<string, ComposePortRange> =>
  Object.fromEntries(ranges.map((range) => [range.service, range]));

describe("parseComposePortRanges (#156)", () => {
  it("finds the three range forms and nothing else", () => {
    const ranges = byService(parseComposePortRanges(RANGED_COMPOSE));
    expect(Object.keys(ranges).sort()).toEqual(["ranged", "ranged2", "ranged3"]);
    expect(ranges.ranged).toEqual({
      service: "ranged",
      raw: "3000-3002:80",
      hostIp: null,
      hostFirst: 3000,
      containerFirst: 80,
      protocol: "tcp",
    });
    expect(ranges.ranged2).toEqual({
      service: "ranged2",
      raw: "8000-8002:8000-8002",
      hostFirst: 8000,
      containerFirst: 8000,
      hostIp: null,
      protocol: "tcp",
    });
    expect(ranges.ranged3).toEqual({
      service: "ranged3",
      raw: "127.0.0.1:3000-3002:80",
      hostIp: "127.0.0.1",
      hostFirst: 3000,
      containerFirst: 80,
      protocol: "tcp",
    });
  });

  it("ignores single-port mappings, variables and protocols", () => {
    const compose = [
      "services:",
      "  web:",
      "    image: nginx",
      "    ports:",
      '      - "80:80"',
      '      - "8080:80"',
      '      - "127.0.0.1:9100:9100"',
      '      - "${API_PORT:-9000}:9000"',
      '      - "${APP_PORT:-8000}:8000"',
      '      - "9090:9090/udp"',
      "      - 80",
      "",
    ].join("\n");
    expect(parseComposePortRanges(compose)).toEqual([]);
  });

  it("reads unquoted, single-quoted and inline-list entries", () => {
    const compose = [
      "services:",
      "  web:",
      "    image: nginx",
      "    ports: ['3000-3002:80', '8080:80']",
      "  other:",
      "    image: nginx",
      "    ports:",
      "      - 4000-4002:4000",
      "",
    ].join("\n");
    const ranges = byService(parseComposePortRanges(compose));
    expect(Object.keys(ranges).sort()).toEqual(["other", "web"]);
    expect(ranges.web?.raw).toBe("3000-3002:80");
    expect(ranges.other?.raw).toBe("4000-4002:4000");
  });

  it("does not mistake long-syntax entries or a range inside ${...} for a range", () => {
    const compose = [
      "services:",
      "  web:",
      "    image: nginx",
      "    ports:",
      "      - target: 80",
      "        published: 3000-3002",
      "        protocol: tcp",
      "  other:",
      "    image: nginx",
      "    ports:",
      '      - "${PORT:-3000-3002}:80"',
      "",
    ].join("\n");
    expect(parseComposePortRanges(compose)).toEqual([]);
  });

  it("returns no ranges for a Compose file without ports", () => {
    expect(parseComposePortRanges("services:\n  web:\n    image: nginx\n")).toEqual([]);
  });

  it("reads list items at the same indent as the ports: key", () => {
    const compose = [
      "services:",
      "  web:",
      "    image: nginx",
      "    ports:",
      '    - "3000-3002:80"',
      '    - "8080:80"',
      "",
    ].join("\n");
    expect(parseComposePortRanges(compose)).toEqual([
      {
        service: "web",
        raw: "3000-3002:80",
        hostIp: null,
        hostFirst: 3000,
        containerFirst: 80,
        protocol: "tcp",
      },
    ]);
  });

  it("stops the list at a sibling key after same-indent items", () => {
    const compose = [
      "services:",
      "  web:",
      "    image: nginx",
      "    ports:",
      '    - "3000-3002:80"',
      "    environment:",
      '      - "3000-3002:80"',
      "",
    ].join("\n");
    expect(parseComposePortRanges(compose)).toHaveLength(1);
  });

  it("reads quoted service keys", () => {
    const compose = [
      "services:",
      '  "web":',
      "    image: nginx",
      "    ports:",
      '      - "3000-3002:80"',
      "  'other':",
      "    image: nginx",
      "    ports:",
      '      - "4000-4002:4000"',
      "",
    ].join("\n");
    const ranges = byService(parseComposePortRanges(compose));
    expect(Object.keys(ranges).sort()).toEqual(["other", "web"]);
    expect(ranges.web?.raw).toBe("3000-3002:80");
    expect(ranges.other?.raw).toBe("4000-4002:4000");
  });
});

describe("portRangeFindings (#156)", () => {
  it("names each range with the issue's skip text", () => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), RANGED_COMPOSE);
    try {
      expect(portRangeFindings(dir, ["docker-compose.yml"])).toEqual([
        {
          label:
            'ranged: ports "3000-3002:80": host port ranges are not supported; publish one port or edit service.json',
          anchor: "cov-port-ranges",
        },
        {
          label:
            'ranged2: ports "8000-8002:8000-8002": host port ranges are not supported; publish one port or edit service.json',
          anchor: "cov-port-ranges",
        },
        {
          label:
            'ranged3: ports "127.0.0.1:3000-3002:80": host port ranges are not supported; publish one port or edit service.json',
          anchor: "cov-port-ranges",
        },
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is empty when the file is missing or has no ranges", () => {
    expect(portRangeFindings("/nonexistent", ["docker-compose.yml"])).toEqual([]);
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "docker-compose.yml"),
      'services:\n  web:\n    image: nginx\n    ports:\n      - "8080:80"\n',
    );
    try {
      expect(portRangeFindings(dir, ["docker-compose.yml"])).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("syncImportedPortRanges (#156)", () => {
  interface Setup {
    dir: string;
    serviceJson: (service: string, manifest: Record<string, unknown>) => string;
  }

  /** A temp dir with the ranged Compose file and a service.json writer under it. */
  const setup = (): Setup => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), RANGED_COMPOSE);
    return {
      dir,
      serviceJson: (service, manifest) => {
        const file = path.join(dir, "services", "probe", service, "service.json");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
        return file;
      },
    };
  };

  const writeArg = (file: string, service: string): { name: string; write: { path: string } } => ({
    name: service,
    write: { path: file },
  });

  it("removes the bare extraPorts entry the importer writes for a range", () => {
    const { dir, serviceJson } = setup();
    try {
      const ranged = serviceJson("ranged", {
        appType: "bring-your-own",
        port: 80,
        extraPorts: [{ port: 80 }],
      });
      const ranged2 = serviceJson("ranged2", {
        appType: "bring-your-own",
        port: 8000,
        extraPorts: [{ port: 8000 }],
      });
      const ranged3 = serviceJson("ranged3", {
        appType: "bring-your-own",
        port: 80,
        extraPorts: [{ port: 80 }],
      });
      const repaired = syncImportedPortRanges(
        [writeArg(ranged, "ranged"), writeArg(ranged2, "ranged2"), writeArg(ranged3, "ranged3")],
        dir,
        ["docker-compose.yml"],
      );
      expect(repaired.sort()).toEqual([ranged, ranged2, ranged3].sort());
      for (const file of [ranged, ranged2, ranged3]) {
        const manifest = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, unknown>;
        expect(manifest).not.toHaveProperty("extraPorts");
        expect(manifest.port).toBe(file === ranged2 ? 8000 : 80);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the entries the importer writes for mappings it keeps", () => {
    const { dir, serviceJson } = setup();
    try {
      const good1 = serviceJson("good1", {
        appType: "bring-your-own",
        port: 9100,
        extraPorts: [{ port: 9100 }],
      });
      const good2 = serviceJson("good2", {
        appType: "bring-your-own",
        port: 9000,
        extraPorts: [{ port: 9000, publish: "${API_PORT:-9000}" }],
      });
      const repaired = syncImportedPortRanges(
        [writeArg(good1, "good1"), writeArg(good2, "good2")],
        dir,
        ["docker-compose.yml"],
      );
      expect(repaired).toEqual([]);
      expect(
        (JSON.parse(fs.readFileSync(good1, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 9100 }]);
      expect(
        (JSON.parse(fs.readFileSync(good2, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 9000, publish: "${API_PORT:-9000}" }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a bare entry when a non-range mapping to the same port explains it", () => {
    const dir = createTempDir();
    const compose = [
      "services:",
      "  mixed:",
      "    image: nginx",
      "    ports:",
      '      - "127.0.0.1:80:80"',
      '      - "3000-3002:80"',
      "",
    ].join("\n");
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), compose);
    try {
      const file = path.join(dir, "services", "probe", "mixed", "service.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        `${JSON.stringify({ appType: "bring-your-own", port: 80, extraPorts: [{ port: 80 }] }, null, 2)}\n`,
      );
      expect(
        syncImportedPortRanges([{ name: "mixed", write: { path: file } }], dir, [
          "docker-compose.yml",
        ]),
      ).toEqual([]);
      expect(
        (JSON.parse(fs.readFileSync(file, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 80 }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("removes only the range-derived entry when a service also has a kept mapping", () => {
    const dir = createTempDir();
    const compose = [
      "services:",
      "  mixed:",
      "    image: nginx",
      "    ports:",
      '      - "8080:80"',
      '      - "3000-3002:80"',
      "",
    ].join("\n");
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), compose);
    try {
      const file = path.join(dir, "services", "probe", "mixed", "service.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        `${JSON.stringify(
          {
            appType: "bring-your-own",
            port: 80,
            extraPorts: [{ port: 80, publish: "8080" }, { port: 80 }],
          },
          null,
          2,
        )}\n`,
      );
      expect(
        syncImportedPortRanges([{ name: "mixed", write: { path: file } }], dir, [
          "docker-compose.yml",
        ]),
      ).toEqual([file]);
      expect(
        (JSON.parse(fs.readFileSync(file, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 80, publish: "8080" }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("matches a renamed service (my_api in Compose, my-api in the plan)", () => {
    const dir = createTempDir();
    const compose = [
      "services:",
      "  my_api:",
      "    image: nginx",
      "    ports:",
      '      - "3000-3002:80"',
      "",
    ].join("\n");
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), compose);
    try {
      const file = path.join(dir, "services", "probe", "my-api", "service.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        `${JSON.stringify({ appType: "bring-your-own", port: 80, extraPorts: [{ port: 80 }] }, null, 2)}\n`,
      );
      expect(
        syncImportedPortRanges([{ name: "my-api", write: { path: file } }], dir, [
          "docker-compose.yml",
        ]),
      ).toEqual([file]);
      expect(
        JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, unknown>,
      ).not.toHaveProperty("extraPorts");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves a manifest alone when there is no write path, no extraPorts or bad JSON", () => {
    const { dir, serviceJson } = setup();
    try {
      const noWrite = serviceJson("ranged", {
        appType: "bring-your-own",
        port: 80,
        extraPorts: [{ port: 80 }],
      });
      const noExtra = serviceJson("ranged2", { appType: "bring-your-own", port: 8000 });
      const bad = path.join(dir, "services", "probe", "ranged3", "service.json");
      fs.mkdirSync(path.dirname(bad), { recursive: true });
      fs.writeFileSync(bad, "{not json");
      expect(
        syncImportedPortRanges(
          [
            { name: "ranged" },
            { name: "ranged2", write: { path: noExtra } },
            { name: "ranged3", write: { path: bad } },
          ],
          dir,
          ["docker-compose.yml"],
        ),
      ).toEqual([]);
      expect(
        (JSON.parse(fs.readFileSync(noWrite, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 80 }]);
      expect(
        JSON.parse(fs.readFileSync(noExtra, "utf-8")) as Record<string, unknown>,
      ).not.toHaveProperty("extraPorts");
      expect(fs.readFileSync(bad, "utf-8")).toBe("{not json");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  /**
   * Repairs a service whose Compose file pairs an anchored mapping with a range, and expects the
   * publish entry kept and the bare range entry removed.
   */
  const repairAnchoredMapping = (compose: string, service: string): void => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), compose);
    try {
      const file = path.join(dir, "services", "probe", service, "service.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        `${JSON.stringify(
          {
            appType: "bring-your-own",
            port: 80,
            extraPorts: [{ port: 80, publish: "8080" }, { port: 80 }],
          },
          null,
          2,
        )}\n`,
      );
      expect(
        syncImportedPortRanges([{ name: service, write: { path: file } }], dir, [
          "docker-compose.yml",
        ]),
      ).toEqual([file]);
      expect(
        (JSON.parse(fs.readFileSync(file, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 80, publish: "8080" }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it("keeps a mapping written with a YAML anchor", () => {
    repairAnchoredMapping(
      [
        "services:",
        "  mixed:",
        "    image: nginx",
        "    ports:",
        '      - &http "8080:80"',
        '      - "3000-3002:80"',
        "",
      ].join("\n"),
      "mixed",
    );
  });

  it("resolves a YAML alias to the anchored mapping", () => {
    repairAnchoredMapping(
      [
        "services:",
        "  a:",
        "    image: nginx",
        "    ports:",
        '      - &http "8080:80"',
        "  b:",
        "    image: nginx",
        "    ports:",
        "      - *http",
        '      - "3000-3002:80"',
        "",
      ].join("\n"),
      "b",
    );
  });

  it("leaves a manifest the importer kept (exists-kept) alone", () => {
    const { dir, serviceJson } = setup();
    try {
      const ranged = serviceJson("ranged", {
        appType: "bring-your-own",
        port: 80,
        extraPorts: [{ port: 80 }],
      });
      expect(
        syncImportedPortRanges(
          [{ name: "ranged", write: { path: ranged, action: "exists-kept" } }],
          dir,
          ["docker-compose.yml"],
        ),
      ).toEqual([]);
      expect(
        (JSON.parse(fs.readFileSync(ranged, "utf-8")) as { extraPorts: unknown }).extraPorts,
      ).toEqual([{ port: 80 }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is a no-op when the Compose file cannot be read", () => {
    const { dir, serviceJson } = setup();
    try {
      const ranged = serviceJson("ranged", {
        appType: "bring-your-own",
        port: 80,
        extraPorts: [{ port: 80 }],
      });
      expect(
        syncImportedPortRanges([writeArg(ranged, "ranged")], dir, ["docker-compose.yml"], {
          readFile: () => null,
        }),
      ).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
