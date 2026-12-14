package main

import (
	"bufio"
	"errors"
	"io"

	mobilecore "liquidglassproxy/mobilecore"
)

func mergeOverrideInput(reader io.Reader) ([]byte, error) {
	const maxSettings = 128 << 10
	input := bufio.NewReaderSize(reader, maxSettings+1)
	settings, err := input.ReadSlice('\n')
	if err != nil || len(settings) > maxSettings+1 {
		return nil, errors.New("配置覆写格式无效或超出大小限制。")
	}
	config, err := io.ReadAll(io.LimitReader(input, maxProfileSize+1))
	if err != nil || len(config) == 0 || len(config) > maxProfileSize {
		return nil, errors.New("配置大小超过 4 MiB 或内容为空。")
	}
	merged, err := mobilecore.MergeProfileOverrides(string(config), string(settings[:len(settings)-1]))
	if err != nil {
		return nil, err
	}
	if len(merged) > maxProfileSize {
		return nil, errors.New("配置大小超过 4 MiB 或内容为空。")
	}
	return []byte(merged), nil
}
