// Assemble verified artifacts from independent build hosts. Build records
// are local evidence, never GitHub attachments.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");

export function prepareRelease({ version, commit, mode, directory, windowsDir, existing }) {
  const tag = "v" + version;
  const zip = "Lgclash-Windows-x64-" + tag + ".zip";
  const apk = "Lgclash-" + tag + "-android-arm64-v8a.apk";
  const dmg = "Lgclash-" + version + "-macOS-universal.dmg";
  if (!["all", "windows", "complete"].includes(mode)) throw Error("Unknown release mode");
  if (mode === "complete" && (!existing || existing.draft || existing.prerelease))
    throw Error("Expected a published Windows release for " + tag);
  if (existing && (existing.tag_name !== tag || (!existing.draft && mode !== "complete")))
    throw Error("Unexpected tag or already published. Use --complete to add the signed clients.");

  const expected = new Map();
  function add(dir, name) {
    const file = join(dir, name);
    const bytes = readFileSync(file);
    if (!bytes.length) throw Error("Empty release file: " + name);
    const hash = sha(bytes);
    expected.set(name, { file, digest: "sha256:" + hash, size: bytes.length });
    return hash;
  }
  function binary(dir, name) {
    const checksum = name + ".sha256";
    const hash = add(dir, name);
    add(dir, checksum);
    if (readFileSync(join(dir, checksum), "utf8").trim() !== hash + "  " + name)
      throw Error("Checksum mismatch: " + name);
    return hash;
  }
  if (mode === "complete") {
    // Retain the already published Windows ZIP byte-for-byte. Validate the
    // checksum file against GitHub's ZIP digest, including its line ending.
    const asset = name => existing.assets.find(item => item.name === name);
    const file = asset(zip);
    const side = asset(zip + ".sha256");
    if (!file?.size || !/^sha256:[a-f0-9]{64}$/.test(file.digest)) throw Error("Missing verified Windows ZIP");
    const line = file.digest.slice(7) + "  " + zip;
    if (!["\r\n", "\n"].some(eol => "sha256:" + sha(line + eol) === side?.digest))
      throw Error("Published Windows checksum does not match");
    for (const item of [file, side]) expected.set(item.name, { digest: item.digest, size: item.size });
  } else {
    const record = JSON.parse(readFileSync(join(windowsDir, zip + ".build.json"), "utf8"));
    if (record.commit !== commit || record.version !== version || binary(windowsDir, zip) !== record.sha256)
      throw Error("Windows package was built from a different revision");
  }
  if (mode !== "windows") {
    if (readFileSync(join(directory, ".commit"), "utf8").trim() !== commit)
      throw Error("Android and macOS must be built from the tagged revision");
    // On a public release, upload notices and checksums before the installers.
    add(directory, "THIRD_PARTY_NOTICES.txt");
    add(directory, "THIRD_PARTY_NOTICES.md");
    binary(directory, dmg);
    binary(directory, apk);
  }

  function pending(release) {
    if (release && release.tag_name !== tag) throw Error("Release tag changed");
    const missing = new Map(expected);
    for (const asset of release?.assets ?? []) {
      const desired = missing.get(asset.name);
      if (!desired || asset.state !== "uploaded" || desired.digest !== asset.digest || desired.size !== asset.size)
        throw Error("Unexpected or mismatched GitHub asset: " + asset.name);
      missing.delete(asset.name);
    }
    const files = [...missing.values()].map(item => item.file);
    if (files.some(path => !path)) throw Error("Published Windows assets were removed");
    return files.sort((a, b) => Number(/\.(apk|dmg|zip)$/.test(a)) - Number(/\.(apk|dmg|zip)$/.test(b)));
  }
  return { pending, files: pending(existing), latest: mode !== "windows", tag };
}
