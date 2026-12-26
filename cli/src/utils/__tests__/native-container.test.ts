// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { makeResource } from "../../test-support/index.js";
import { createInfraServiceJson } from "../infra-presets.js";
import {
  dockerRunArgs,
  dockerRunLine,
  isNativeContainerService,
  NATIVE_CONTAINER_LABEL,
  nativeContainerName,
  shellQuote,
} from "../native-container.js";

const options = { projectName: "shop", projectRoot: "/tmp", envKeys: [] as string[] };

describe("containers in a local-process run", () => {
  it("takes only a ready-made image with no command and nothing to build", () => {
    expect(
      isNativeContainerService(makeResource("db", "bring-your-own", { image: "postgres" })),
    ).toBe(true);
    expect(
      isNativeContainerService(
        makeResource("db", "bring-your-own", { image: "postgres", command: "x" }),
      ),
    ).toBe(false);
    expect(
      isNativeContainerService(
        makeResource("db", "bring-your-own", { image: "postgres", dockerfile: "Dockerfile" }),
      ),
    ).toBe(false);
    expect(isNativeContainerService(makeResource("api", "backend"))).toBe(false);
  });

  it("publishes a catalog tool's port to the port its image listens on (#527)", () => {
    const published = (config: Record<string, unknown>) =>
      dockerRunArgs(makeResource("db", "bring-your-own", config), options).args.filter(
        (_, i, args) => args[i - 1] === "-p",
      );
    const mysql = createInfraServiceJson("db", "main", "mysql", undefined, { port: 3307 });
    expect(published(mysql)).toEqual(["127.0.0.1:3307:3306"]);
    // Its API and dashboard share one port, so one mapping is enough: Docker refuses the same mapping twice.
    expect(published({ ...createInfraServiceJson("db", "main", "qdrant"), port: 6334 })).toEqual([
      "127.0.0.1:6334:6333",
    ]);
    const minio = createInfraServiceJson("db", "main", "minio", undefined, {
      port: 9001,
      uiPorts: { 9001: 9002 },
    });
    expect(published(minio)).toEqual(["127.0.0.1:9001:9000", "127.0.0.1:9002:9001"]);
    // An image outside the catalog, or a tool told to listen elsewhere, listens on `port`.
    expect(published({ image: "acme/db", port: 3307 })).toEqual(["127.0.0.1:3307:3307"]);
    const redis = createInfraServiceJson("db", "main", "redis", undefined, { port: 6380 });
    expect(
      published({ ...redis, container: { command: ["redis-server", "--port", "6380"] } }),
    ).toEqual(["127.0.0.1:6380:6380"]);
  });

  it("names one container per project and service", () => {
    expect(nativeContainerName("My Shop", "postgres")).toBe("flisk-my-shop-postgres");
  });

  it("publishes on loopback, passes env by name and maps volumes and container options", () => {
    const resource = makeResource("cache", "bring-your-own", {
      image: "redis:8-alpine",
      port: 6379,
      extraPorts: [{ port: 8001, hostPort: 18001 }],
      volumes: [
        { source: "data", target: "/data" },
        { source: "pgdata", target: "/var/lib/postgresql/data", name: "app_dev_postgres" },
        { source: "./conf", target: "/conf", readOnly: true },
      ],
      container: {
        user: "999:1000",
        capDrop: ["ALL"],
        command: ["sh", "-c", 'redis-server --requirepass "$${REDIS_PASSWORD}"'],
      },
    });
    const { args, errors } = dockerRunArgs(resource, { ...options, envKeys: ["REDIS_PASSWORD"] });
    expect(errors).toEqual([]);
    expect(args).toEqual([
      "run",
      "--rm",
      "--name",
      "flisk-shop-cache",
      "--label",
      `${NATIVE_CONTAINER_LABEL}=/tmp`,
      "-p",
      "127.0.0.1:6379:6379",
      "-p",
      "127.0.0.1:18001:8001",
      "-e",
      "REDIS_PASSWORD",
      "--mount",
      `type=volume,source=shop_data,target=/data,volume-label=${NATIVE_CONTAINER_LABEL}=/tmp`,
      "--mount",
      `type=volume,source=app_dev_postgres,target=/var/lib/postgresql/data,volume-label=${NATIVE_CONTAINER_LABEL}=/tmp`,
      "-v",
      `${resolve("/tmp/cache", "./conf")}:/conf:ro`,
      "--init",
      "--cap-drop",
      "ALL",
      "--user",
      "999:1000",
      "redis:8-alpine",
      "sh",
      "-c",
      'redis-server --requirepass "${REDIS_PASSWORD}"',
    ]);
  });

  it("labels named volumes Docker creates, quoting a root with a comma", () => {
    const resource = makeResource("db", "bring-your-own", {
      image: "postgres",
      volumes: [
        { source: "data", target: "/var/lib/postgresql/data" },
        { source: "cache", target: "/cache", readOnly: true },
      ],
    });
    const { args, errors } = dockerRunArgs(resource, {
      ...options,
      projectRoot: "/work/shop, main",
    });
    expect(errors).toEqual([]);
    expect(args).toContain(
      `type=volume,source=shop_data,target=/var/lib/postgresql/data,volume-label=${NATIVE_CONTAINER_LABEL}="/work/shop, main"`,
    );
    expect(args).toContain(
      `type=volume,source=shop_cache,target=/cache,ro,volume-label=${NATIVE_CONTAINER_LABEL}="/work/shop, main"`,
    );
  });

  it("refuses a bind mount that leaves the project", () => {
    const resource = makeResource("db", "bring-your-own", {
      image: "postgres",
      volumes: [{ source: "../../etc", target: "/etc/x" }],
    });
    expect(dockerRunArgs(resource, options).errors).toEqual([
      expect.stringMatching(/volume \.\.\/\.\.\/etc is outside the project/),
    ]);
  });

  it("removes a leftover container first and execs docker run, quoting each word", () => {
    expect(
      dockerRunLine(["run", "--name", "flisk-shop-db", "img", "a b"], "flisk-shop-db", "darwin"),
    ).toBe(
      "docker rm -f flisk-shop-db >/dev/null 2>&1; exec docker run --name flisk-shop-db img 'a b'",
    );
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });
});
