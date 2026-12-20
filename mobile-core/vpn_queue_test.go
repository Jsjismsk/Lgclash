//go:build with_gvisor && darwin

package mobilecore

import (
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestTUNFifoShutdown(t *testing.T) {
	workers := func() int {
		buf := make([]byte, 2<<20)
		n := runtime.Stack(buf, true)
		return strings.Count(string(buf[:n]), "fifo.(*queueDispatcher).dispatchLoop")
	}
	baseline := workers()
	for i := 0; i < 4; i++ {
		pair := vpnPair(t)
		if err := Start(sample, t.TempDir(), int64(pair[0]), guardFunc(func(int64) bool { return false }), "rule"); err != nil {
			t.Fatal(err)
		}
		if device == nil || device.queue == nil {
			t.Fatal("fixture did not create the native send queue")
		}
		Stop()
	}
	deadline := time.Now().Add(time.Second)
	for workers() > baseline && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	remaining := workers()
	t.Logf("queue workers before=%d after=%d", baseline, remaining)
	if remaining > baseline {
		t.Fatalf("leaked %d TUN send workers", remaining-baseline)
	}
}
