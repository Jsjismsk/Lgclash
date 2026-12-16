import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { prepareRelease } from "./release-assets.mjs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "lgclash-release-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (name, data) => writeFileSync(join(directory, name), data);
  const commit = "a".repeat(64);
  const version = "0.1.44";
  const zip = "Lgclash-Windows-x64-v0.1.44.zip";
  const apk = "Lgclash-v0.1.44-android-arm64-v8a.apk";
  const dmg = "Lgclash-0.1.44-macOS-universal.dmg";
  for (const name of [zip, apk, dmg]) {
    write(name, name);
    write(name + ".sha256", hash(name) + "  " + name + (name === zip ? "\r\n" : "\n"));
  }
  write(".commit", commit);
  write(zip + ".build.json", JSON.stringify({ version, commit, sha256: hash(zip) }));
  for (const ext of ["md", "txt"]) write("THIRD_PARTY_NOTICES." + ext, "licenses");
  const prepare = (mode, existing) => prepareRelease({ version, commit, mode, directory, windowsDir: directory, existing });
  return { prepare, write, zip, apk, dmg };
}

function remote(files, draft = false) {
  const assets = files.map(file => {
    const bytes = readFileSync(file);
    return { name: basename(file), digest: "sha256:" + hash(bytes), state: "uploaded", size: bytes.length };
  });
  return { assets, draft, tag_name: "v0.1.44" };
}

test("one release for three platforms, resumes a verified draft and never exposes build records", t => {
  const { prepare } = fixture(t);
  const plan = prepare("all");
  assert.equal(plan.files.length, 8);
  assert.equal(plan.latest, true);
  assert.ok(!plan.files.some(file => file.endsWith(".json") || file.endsWith(".commit")));
  const draft = remote(plan.files.slice(0, 3), true);
  assert.equal(prepare("all", draft).files.length, 5);
  assert.deepEqual(plan.pending(remote(plan.files)), []);
  draft.assets[0].digest = "sha256:" + "f".repeat(64);
  assert.throws(() => prepare("all", draft), /mismatched/);
});

test("Windows first leaves Latest alone and completion preserves the exact published ZIP and checksum", t => {
  const { prepare, zip, apk, dmg } = fixture(t);
  const win = prepare("windows");
  assert.equal(win.latest, false);
  assert.deepEqual(win.files.map(file => basename(file)).sort(), [zip, zip + ".sha256"]);
  const existing = remote(win.files);
  assert.throws(() => prepare("all", existing), /already published/);
  assert.throws(() => prepare("complete"), /published Windows/);
  const complete = prepare("complete", existing);
  assert.equal(complete.latest, true);
  assert.equal(complete.files.length, 6);
  const names = complete.files.map(file => basename(file));
  assert.deepEqual(names.slice(-2), [dmg, apk]);
  assert.ok(!names.some(name => name.startsWith(zip)));
  existing.assets.push(...remote(complete.files).assets);
  assert.deepEqual(complete.pending(existing), []);
  existing.assets.find(a => a.name === zip).digest = "sha256:" + "0".repeat(64);
  assert.throws(() => prepare("complete", existing), /checksum/);
});

test("conflicting commits, corrupt checksums and unexpected assets cannot be published", t => {
  const { prepare, write, apk, zip } = fixture(t);
  const draft = remote(prepare("windows").files, true);
  draft.assets[0].name = "unknown";
  assert.throws(() => prepare("all", draft), /Unexpected/);
  write(apk, "wrong");
  assert.throws(() => prepare("all"), /Checksum/);
  write(".commit", "b".repeat(64));
  assert.throws(() => prepare("all"), /tagged revision/);
  write(zip + ".build.json", "{}");
  assert.throws(() => prepare("windows"), /different revision/);
});
