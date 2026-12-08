import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readConfig } from "../src/config.js";
import { backup, restore } from "../scripts/storage.js";

test("configuration rejects invalid startup values without requiring paid provider credentials", () => {
  assert.throws(() => readConfig({}), /EMAIL_DEMO_KEY/);
  assert.throws(
    () =>
      readConfig({
        EMAIL_DEMO_KEY: "replace-with-your-private-workspace-password",
      }),
    /EMAIL_DEMO_KEY/,
  );
  assert.throws(
    () => readConfig({ EMAIL_DEMO_KEY: "secret", PORT: "abc" }),
    /PORT/,
  );
  assert.throws(
    () => readConfig({ EMAIL_DEMO_KEY: "secret", SHUTDOWN_TIMEOUT_MS: "0" }),
    /SHUTDOWN/,
  );
  const config = readConfig({
    EMAIL_DEMO_KEY: "secret",
    NODE_ENV: "production",
  });
  assert.equal(config.port, 3000);
  assert.equal(config.warnings.length, 2);
  assert.ok(!JSON.stringify(config).includes("secret"));
});

test("offline snapshot roundtrip preserves records, batches, before-images and profile bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "handoff-backup-"));
  const paths = {
    research: join(dir, "live/research"),
    dashboard: join(dir, "live/dashboard.json"),
  };
  try {
    mkdirSync(join(paths.research, "batches"), { recursive: true });
    mkdirSync(join(paths.research, "update-backups/previous"), {
      recursive: true,
    });
    writeFileSync(
      join(paths.research, "record.json"),
      '{"manual_contacts":[{"name":"Test"}],"notes":"keep"}',
    );
    writeFileSync(
      join(paths.research, "batches/batch.json"),
      '{"status":"paused"}',
    );
    writeFileSync(
      join(paths.research, "update-backups/previous/record.json"),
      '{"before":true}',
    );
    writeFileSync(paths.dashboard, '{"profiles":[{"name":"Original"}]}');
    writeFileSync(join(paths.research, ".env"), "DO_NOT_COPY=secret");
    const snapshot = join(dir, "snapshot");
    const manifest = backup(snapshot, paths);
    assert.equal(manifest.files.length, 4);
    assert.ok(!manifest.files.some((f) => f.path.includes(".env")));
    const target = {
      research: join(dir, "restored/research"),
      dashboard: join(dir, "restored/dashboard.json"),
    };
    restore(snapshot, target);
    assert.deepEqual(
      readFileSync(target.dashboard),
      readFileSync(paths.dashboard),
    );
    assert.deepEqual(
      readFileSync(join(target.research, "record.json")),
      readFileSync(join(paths.research, "record.json")),
    );
    assert.deepEqual(
      readFileSync(join(target.research, "batches/batch.json")),
      readFileSync(join(paths.research, "batches/batch.json")),
    );
    assert.throws(() => restore(snapshot, target), /empty research/);
    assert.throws(() => backup(snapshot, paths), /already exists/);
    assert.throws(
      () => backup(join(paths.research, "snapshot"), paths),
      /separate/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("restore validates checksums and traversal before writing any destination", () => {
  const dir = mkdtempSync(join(tmpdir(), "handoff-restore-"));
  try {
    const source = {
      research: join(dir, "source"),
      dashboard: join(dir, "dashboard.json"),
    };
    mkdirSync(source.research);
    writeFileSync(join(source.research, "one.json"), "{}");
    const snapshot = join(dir, "snapshot");
    const manifest = backup(snapshot, source);
    const target = {
      research: join(dir, "target"),
      dashboard: join(dir, "target-dashboard.json"),
    };
    writeFileSync(join(snapshot, "research/one.json"), '{"changed":true}');
    assert.throws(() => restore(snapshot, target), /checksum/);
    manifest.files[0].path = "research/../outside.json";
    writeFileSync(join(snapshot, "manifest.json"), JSON.stringify(manifest));
    assert.throws(() => restore(snapshot, target), /Unsafe/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
