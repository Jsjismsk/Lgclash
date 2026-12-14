//go:build darwin

package main

import (
	"errors"
	"io"
	"net"
	"os"
	"testing"
	"time"

	tun "github.com/metacubex/sing-tun"
	"golang.org/x/sys/unix"
)

var testRequest = [8]byte{2, 3, 0x05, 0xdc, 198, 18, 0, 1}

func TestRestrictedDeviceOptions(t *testing.T) {
	opts, err := optionsFor(testRequest)
	if err != nil || opts.MTU != 1500 || !opts.AutoRoute || opts.DNSMode != tun.DNSModeNative ||
		opts.Inet4Address[0].String() != "198.18.0.1/30" || opts.Inet6Address[0].String() != "fdfe:dcba:9876::1/126" {
		t.Fatalf("unexpected options: %+v %v", opts, err)
	}
	for _, invalid := range []struct {
		index int
		value byte
	}{
		{0, 1}, {1, 4}, {2, 4}, {2, 36}, {4, 127}, {5, 20}, {7, 0}, {7, 2}, {7, 3},
	} {
		request := testRequest
		request[invalid.index] = invalid.value
		if _, err := optionsFor(request); err == nil {
			t.Fatalf("accepted invalid request: %v", request)
		}
	}
}

type pipeDevice struct{ *os.File }

func (p pipeDevice) DeviceFD() int { return int(p.Fd()) }

// This fixture never opens a real tunnel or registers DNS.
func TestDeviceLease(t *testing.T) {
	for _, fail := range []bool{true, false} {
		fds, err := unix.Socketpair(unix.AF_UNIX, unix.SOCK_STREAM, 0)
		if err != nil {
			t.Fatal(err)
		}
		var pair [2]*net.UnixConn
		for i, fd := range fds {
			f := os.NewFile(uintptr(fd), "lease")
			conn, err := net.FileConn(f)
			f.Close()
			if err != nil {
				t.Fatal(err)
			}
			pair[i] = conn.(*net.UnixConn)
			t.Cleanup(func() { conn.Close() })
		}
		client := pair[0]
		client.SetDeadline(time.Now().Add(3 * time.Second))
		reader, writer, err := os.Pipe()
		if err != nil {
			t.Fatal(err)
		}
		defer reader.Close()
		defer writer.Close()
		done := make(chan error, 1)
		unavailable := errors.New("device failed")
		go func() {
			done <- serve(pair[1], func(tun.Options) (device, error) {
				if fail {
					return nil, unavailable
				}
				return pipeDevice{reader}, nil
			})
		}()
		if _, err := client.Write(testRequest[:]); err != nil {
			t.Fatal(err)
		}
		var b [1]byte
		oob := make([]byte, unix.CmsgSpace(4))
		n, control, _, _, err := client.ReadMsgUnix(b[:], oob)
		if fail {
			if !errors.Is(err, io.EOF) || <-done != unavailable {
				t.Fatalf("unexpected startup result %v", err)
			}
			continue
		}
		if err != nil || n != 1 || b[0] != 2 {
			t.Fatalf("missing device %v", err)
		}
		msgs, err := unix.ParseSocketControlMessage(oob[:control])
		if err != nil || len(msgs) != 1 {
			t.Fatalf("control message %v", err)
		}
		received, err := unix.ParseUnixRights(&msgs[0])
		if err != nil || len(received) != 1 {
			t.Fatalf("rights %v", err)
		}
		if _, err := writer.Write([]byte{42}); err != nil {
			t.Fatal(err)
		}
		n, err = unix.Read(received[0], b[:])
		unix.Close(received[0])
		if err != nil || n != 1 || b[0] != 42 {
			t.Fatal("descriptor did not refer to the intended device")
		}
		client.Close()
		select {
		case err := <-done:
			if err != nil || reader.Fd() != ^uintptr(0) {
				t.Fatalf("descriptor retained on disconnect: %v", err)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("device still open after disconnect")
		}
	}
}
