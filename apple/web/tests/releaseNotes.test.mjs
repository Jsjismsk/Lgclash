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

test("download matrix contains exact versioned URLs and does not imply nonexistent builds",()=>{
  const target={repo:"Jsjismsk/Lgclash",tag:"v0.2.0"}
  const files=["Lgclash-v0.2.0-android-arm64-v8a.apk","Lgclash-0.2.0-macOS-universal.dmg"]
  const names=files.flatMap(file=>[file,file+".sha256"])
  const body=releaseNotes("## ✦ Test",names,"local",target)
  for(const file of names)assert.ok(body.includes("https://github.com/Jsjismsk/Lgclash/releases/download/v0.2.0/"+file))
  assert.match(body,/\| Android \| \[!\[APK/)
  assert.match(body,/\| macOS \| \[!\[DMG/)
  assert.doesNotMatch(body,/armv7|Windows|Linux|latest/)
  const apk=releaseNotes("Only Android",names.slice(0,2),"local",target)
  assert.ok(!apk.includes("macOS"))
  assert.throws(()=>releaseNotes("bad",files,"local",target))
})
