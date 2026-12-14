package main

import (
	"bytes"
	"compress/gzip"
	"compress/zlib"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"io"
	"strings"
	"unicode/utf8"

	"github.com/metacubex/mihomo/component/age"
	"go.yaml.in/yaml/v3"
	"golang.org/x/text/encoding/ianaindex"
	mobilecore "liquidglassproxy/mobilecore"
)

type importOptions struct {
	ageKey, charset string
	subscription    bool
}

var errValidation = errors.New("Mihomo 校验失败，请检查配置的节点、策略组和规则。")

func readSubscription(data []byte, charset string) ([]byte, error) {
	if len(data) > maxProfileSize {
		return nil, errors.New("配置大小超过 4 MiB。")
	}
	var reader io.ReadCloser
	var err error
	switch {
	case bytes.HasPrefix(data, []byte{0x1f, 0x8b}):
		reader, err = gzip.NewReader(bytes.NewReader(data))
	case len(data) > 1 && data[0] == 0x78 && binary.BigEndian.Uint16(data[:2])%31 == 0:
		reader, err = zlib.NewReader(bytes.NewReader(data))
	}
	if err != nil {
		return nil, errProfile
	}
	if reader != nil {
		defer reader.Close()
		data, err = io.ReadAll(io.LimitReader(reader, maxProfileSize+1))
		if err != nil || len(data) > maxProfileSize {
			return nil, errors.New("配置大小超过 4 MiB 或压缩数据损坏。")
		}
	}
	// A BOM takes precedence over HTTP metadata. Some panels label UTF-8
	// exports incorrectly, so use the declared charset only when necessary.
	hasUTF16BOM := false
	switch {
	case bytes.HasPrefix(data, []byte{0xef, 0xbb, 0xbf}):
		data, charset = data[3:], ""
	case bytes.HasPrefix(data, []byte{0xff, 0xfe}):
		data, charset, hasUTF16BOM = data[2:], "UTF-16LE", true
	case bytes.HasPrefix(data, []byte{0xfe, 0xff}):
		data, charset, hasUTF16BOM = data[2:], "UTF-16BE", true
	}
	// Mihomo's decryptor reads ASCII armor. Wrap binary AGE in the same
	// envelope before passing it to the native parser.
	if bytes.HasPrefix(data, []byte("age-encryption.org/v1")) {
		return pem.EncodeToMemory(&pem.Block{Type: "AGE ENCRYPTED FILE", Bytes: data}), nil
	}
	if charset != "" && (hasUTF16BOM || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0) {
		encoding, err := ianaindex.MIME.Encoding(charset)
		if err != nil || encoding == nil {
			return nil, errProfile
		}
		data, err = encoding.NewDecoder().Bytes(data)
		if err != nil || bytes.ContainsRune(data, utf8.RuneError) {
			return nil, errProfile
		}
	}
	if len(bytes.TrimSpace(data)) == 0 || len(data) > maxProfileSize || !utf8.Valid(data) {
		return nil, errProfile
	}
	return data, nil
}

// Both hosts share byte-to-profile conversion. Validation runs against the
// restricted runtime profile, without applying it or starting any listener.
func normalize(input []byte, options importOptions) ([]byte, error) {
	data, err := readSubscription(input, options.charset)
	if err != nil {
		return nil, err
	}
	if trimmed := bytes.TrimSpace(data); bytes.HasPrefix(trimmed, []byte(age.FileHeader)) {
		key := strings.TrimSpace(options.ageKey)
		if key == "" {
			return nil, errors.New("此订阅需要 AGE 私钥。")
		}
		data, err = age.DecryptBytes(trimmed, key)
		if err != nil {
			return nil, errors.New("无法解密配置，请检查 AGE 私钥。")
		}
	}
	canonical, err := mobilecore.NormalizeProfile(string(data), options.subscription)
	if err != nil {
		return nil, errProfile
	}
	document, err := parseProfile([]byte(canonical))
	if err != nil {
		return nil, err
	}
	addDefaultRouting(document)
	normalized, err := yaml.Marshal(document)
	if err != nil || len(normalized) > maxProfileSize {
		return nil, errProfile
	}
	prepared, err := prepareProfile(document, 7897, "rule")
	if err != nil {
		return nil, err
	}
	if _, err = parseRuntime(prepared); err != nil {
		return nil, err
	}
	return normalized, nil
}
