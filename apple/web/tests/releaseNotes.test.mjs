import test from "node:test"
import assert from "node:assert/strict"
import { releaseNotes } from "../../../scripts/release-notes.mjs"

test("macOS notes follow actual build provenance and are absent for APK-only releases",()=>{
  const local=releaseNotes("Changes",["Mac.dmg","Phone.apk"],"local")
  for (const part of ["Mac.dmg","Apple Developer ID","仍要打开","隐私与安全性","应用程序","sha256","Apple 官方说明"])
    assert.ok(local.includes(part))
  assert.ok(!releaseNotes("Changes",["Mac.dmg"],"notarized").includes("仍要打开"))
  assert.equal(releaseNotes("Changes",["Phone.apk"],"local"),"Changes")
  assert.throws(()=>releaseNotes("Changes",["Mac.dmg"],"unknown"))
})
