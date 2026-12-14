package main

import (
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"go.yaml.in/yaml/v3"
)

const tunAuthorizationTimeout = 2 * time.Minute

func enableTUN(profile []byte, root *yaml.Node) ([]byte, error) {
	var prepared map[string]any
	if err := yaml.Unmarshal(profile, &prepared); err != nil {
		return nil, err
	}
	settings := map[string]any{
		"enable":                true,
		"auto-route":            true,
		"auto-detect-interface": true,
	}
	if source := field(root, "tun"); source != nil {
		var original struct {
			MTU int `yaml:"mtu"`
		}
		if err := source.Decode(&original); err != nil || original.MTU != 0 && (original.MTU < 1280 || original.MTU > 9000) {
			return nil, errors.New("TUN MTU 必须在 1280 到 9000 之间。")
		}
		if original.MTU != 0 {
			settings["mtu"] = original.MTU
		}
	}
	prepared["tun"] = settings
	return yaml.Marshal(prepared)
}

func requestTUN(concord, manifest, address, token string) (*exec.Cmd, func(), error) {
	if manifest == "" {
		return nil, nil, errors.New("应用缺少 TUN 签名清单，请重新安装 Lgclash。")
	}
	// Verify the enclosing resource seal before trusting the hashes handed
	// to the administrator-approved process.
	app := filepath.Dir(filepath.Dir(filepath.Dir(manifest)))
	if err := exec.Command("/usr/bin/codesign", "--verify", "--deep", "--strict", "--all-architectures", app).Run(); err != nil {
		return nil, nil, errors.New("无法验证应用签名，TUN 未启动。请重新安装 Lgclash。")
	}
	file, err := os.ReadFile(manifest)
	if err != nil {
		return nil, nil, errors.New("无法读取 TUN 签名清单，请重新安装 Lgclash。")
	}
	digests := strings.Fields(string(file))
	if len(digests) != 2 || !validSHA256(digests[0]) || !validSHA256(digests[1]) {
		return nil, nil, errors.New("TUN 签名清单无效，请重新安装 Lgclash。")
	}
	dir, err := os.MkdirTemp("", "lgclash-tun-")
	if err != nil {
		return nil, nil, err
	}
	cleanup := func() { _ = os.RemoveAll(dir) }
	input := filepath.Join(dir, "token")
	if err := os.WriteFile(input, []byte(token+"\n"), 0600); err != nil {
		cleanup()
		return nil, nil, err
	}
	launcher := filepath.Join(filepath.Dir(concord), "lgclash-tun")
	return exec.Command("/usr/bin/osascript", "-e", tunAppleScript,
			tunLaunchScript, concord, launcher, digests[0], digests[1], input,
			strconv.Itoa(os.Getpid()), strconv.Itoa(os.Getuid()), strconv.Itoa(os.Getgid()), address),
		cleanup, nil
}

func validSHA256(value string) bool {
	digest, err := hex.DecodeString(value)
	return err == nil && len(digest) == 32 && value == strings.ToLower(value)
}

// AppleScript asks macOS for administrator approval. The password is never read
// by Lgclash. The arguments are individually quoted before entering the shell.
const tunAppleScript = `
on run argv
	set command to "/bin/sh -c " & quoted form of (item 1 of argv) & " lgclash-tun"
	repeat with argumentNumber from 2 to count of argv
		set command to command & " " & quoted form of (item argumentNumber of argv)
	end repeat
	do shell script command with prompt "Lgclash · TUN" with administrator privileges
end run
`

// The root process runs only the two signed executables copied into a one-use
// private directory. The hashes cover the copy, avoiding a replacement race
// against the application's original executable while the prompt was open.
const tunLaunchScript = `
set -eu
umask 077
directory=$(/usr/bin/mktemp -d /private/var/tmp/com.liquidglassproxy.tun.XXXXXXXX)
trap '/bin/rm -rf "$directory"' EXIT
/usr/bin/install -m 0700 "$1" "$directory/concord"
/usr/bin/install -m 0700 "$2" "$directory/launcher"
concord_hash=$(/usr/bin/shasum -a 256 "$directory/concord")
launcher_hash=$(/usr/bin/shasum -a 256 "$directory/launcher")
test "${concord_hash%% *}" = "$3"
test "${launcher_hash%% *}" = "$4"
/usr/bin/codesign --verify --strict --all-architectures "$directory/concord"
/usr/bin/codesign --verify --strict --all-architectures "$directory/launcher"
"$directory/launcher" "$directory/concord" "$5" "$6" "$7" "$8" "$9"
`
