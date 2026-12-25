// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { createHash } from "node:crypto";

/**
 * SHA-256 (with LF line endings) of every version of each `docker-templates` script that a Flisk release has shipped,
 * oldest first. A project that committed one of these unedited can be updated safely; any other content is the team's own.
 *
 * Changed one of the scripts? Append its new hash and keep the old ones: projects still have them.
 */
export const SHIPPED_RUNTIME_ASSET_HASHES: Readonly<Record<string, readonly string[]>> = {
  "bun-hoisted-symlink-fix.sh": [
    "7aeaa5a68c5549916543c03483ac657833d8edf5e764da1f7cdd846947742fe2", // 1.3.189 to 1.3.190
    "2655a4c8e3d3bf804ad38c1c4c600d4d54b11c492854b6fdb60bf1bd0fe142c9", // 1.3.191 to 1.4.94
  ],
  "infisical-entrypoint.sh": [
    "93646e779e2bd247d15ba157b0ea5d6afc5a36d84bf7c555810dec685c7aac08", // 1.3.189 to 1.3.190
    "7f8cf61f17ab8e654792d010a5edc3add6d818817d0272ec16c18e05c5280998", // 1.3.191 to 1.3.207
    "7e273f36ac4e50bdd2d75d74223d6a41b2cdca128805c3cc843871d669c167d0", // 1.4.0 to 1.4.73
    "7f529bbe05ad069f7ead37c7b86f08e6ccda7f3c460816ccebca8d351fa5c8a2", // 1.4.74
    "2a1599a7eb7c1a47f91b96d5ea9f7241f1deb7d7e78ab4a22e2f0a6bf344f0b9", // 1.4.75 to 1.4.79
    "a33e25701485eb51eea249998e43be987ad25afbfc012f96e518f4e053345e9d", // 1.4.80 to 1.4.94
  ],
  "install-deps.sh": [
    "b5de0af76f88a39bd2070964a16d2bbbc536ebf849d17fbb239f7b7b7e6c6579", // 1.3.189 to 1.3.190
    "9b82415d969521807bf0621bb9f92ed069dcdcfeaf8720bb6aa94b35d6742280", // 1.3.191 to 1.3.207
    "40f31ca2b117524973d669f3e83a902ea7a43da5194f48ef451f909f20946a3c", // 1.4.0 to 1.4.23
    "794d0153b8437891aeafa40b9fd74d954b599c61d8560b9ecf8c0a69c4e2820f", // 1.4.24 to 1.4.69
    "fd1dc0638a875e6c84bdf233570f72fbc1cc705bfa3a673217f10a34cad38658", // 1.4.70 to 1.4.72
    "6e2798ca0be701eb75d55f2b3f68caf54a4251fec5e5ae77f41772815e5f0bd1", // 1.4.73
    "721d7b4f8f11033d67fedf6358d52831b3c6f2500d8690432e4eab2bcb80690f", // 1.4.74 to 1.4.86
    "1abb411edff2db2e303a2d8e33a185b698f0143e50187c76322084405d318268", // 1.4.87 to 1.4.94
  ],
  "prisma-bun-client-link-fix.sh": [
    "d89c729fe155e8e340abf13969be37b559dd3d9e158a43cbd98e2aa6b4d48dae", // 1.3.189 to 1.3.190
    "d3cacdec2fdf072fcd0eae548283bdef1bbdadfcbd9924002a48732bf65984ad", // 1.3.191 to 1.4.94
  ],
  "prisma-normalize-client.sh": [
    "670bf39c1e66d1e4e6ac72335f04065412c68eb2a592e3e557ec25d2cf2cbbbd", // 1.3.189 to 1.3.190
    "0fd37a4acf569c3a5bc82f5bddfa654c47d81c77e3742274c28051a7bb5f22d6", // 1.3.191 to 1.4.94
  ],
};

/**
 * SHA-256 of the known `install-deps.sh` copies whose only edit is `bun install --ignore-scripts`. The Flisk starters come
 * with one, as a guard against install scripts of dependencies. Flisk updates such a copy but never takes the flag away.
 *
 * Changed install-deps.sh? Append the hash of `withIgnoreScripts(<the new script>)` and keep the old ones.
 */
export const GUARDED_INSTALL_DEPS_HASHES: readonly string[] = [
  // Based on 1.4.0. Bun 1.4 refuses its `--concurrent-tasks` flag.
  "2f6c68f91580a1f53d1fc2fba34f247c3000f2e377779553b9bfc30355fbfe40",
  // Based on 1.4.90 to 1.4.95.
  "a963ad067dd29e439acf7b6198a7555797cc7e0c3ff85919bf92bcd41b647f55",
];

function hashOf(content: Buffer): string {
  const text = content.toString("utf-8").replace(/\r\n/g, "\n");
  return createHash("sha256").update(text).digest("hex");
}

/** Whether `content` is a version of the `docker-templates` script `name` that Flisk itself shipped, so nobody edited it. */
export function isShippedRuntimeAsset(name: string, content: Buffer): boolean {
  return (
    Object.hasOwn(SHIPPED_RUNTIME_ASSET_HASHES, name) &&
    (SHIPPED_RUNTIME_ASSET_HASHES[name] ?? []).includes(hashOf(content))
  );
}

/** Whether `content` is Flisk's `install-deps.sh`, of any known version, with only `--ignore-scripts` added. */
export function isGuardedInstallDeps(name: string, content: Buffer): boolean {
  return name === "install-deps.sh" && GUARDED_INSTALL_DEPS_HASHES.includes(hashOf(content));
}

/** `install-deps.sh` with `--ignore-scripts` on its `bun install`, and without the remark on why that flag is missing. */
export function withIgnoreScripts(script: Buffer): Buffer {
  const command = "bun install $args";
  const remark = " # NOSONAR S6505:";
  const lines = script.toString("utf-8").split("\n");
  const guarded = lines.map((line) => {
    if (line.trimStart().startsWith(command)) {
      return line.replace("bun install", "bun install --ignore-scripts");
    }
    const at = line.indexOf(remark);
    return at === -1 ? line : line.slice(0, at);
  });
  return Buffer.from(guarded.join("\n"), "utf-8");
}
