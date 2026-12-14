package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

const concordRPCTimeout = 30 * time.Second
const maxRPCFrame = 24 << 20

type concordRPC struct {
	conn     *net.TCPConn
	process  *os.Process
	finished chan struct{}
	exitErr  error
	nextID   int
	logs     uint64
}

type rpcMessage struct {
	ID     int             `json:"id"`
	Error  json.RawMessage `json:"error"`
	Result json.RawMessage `json:"result"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
}

func openConcord(binary string) (*concordRPC, error) {
	listener, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		return nil, err
	}
	defer listener.Close()
	if err := listener.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		return nil, err
	}

	var key [16]byte
	rand.Read(key[:])
	token := hex.EncodeToString(key[:])
	task := exec.Command(binary, strconv.Itoa(listener.Addr().(*net.TCPAddr).Port))
	task.Stdin = strings.NewReader(token + "\n")
	task.Env = childEnvironment()
	if err := task.Start(); err != nil {
		return nil, err
	}
	rpc := &concordRPC{process: task.Process, finished: make(chan struct{})}
	go func() {
		rpc.exitErr = task.Wait()
		close(rpc.finished)
	}()
	rpc.conn, err = listener.AcceptTCP()
	if err != nil {
		rpc.close()
		return nil, err
	}
	if err := rpc.authenticate([]byte(token)); err != nil {
		rpc.close()
		return nil, err
	}
	return rpc, nil
}

func childEnvironment() []string {
	result := make([]string, 0, len(os.Environ()))
	for _, value := range os.Environ() {
		if !strings.HasPrefix(value, "LGCLASH_CONTROLLER_SECRET=") &&
			!strings.HasPrefix(value, "LGCLASH_SUBSCRIPTION_AGE_KEY=") &&
			!strings.HasPrefix(value, "CONCORD_DEBUG=") {
			result = append(result, value)
		}
	}
	return result
}

func (rpc *concordRPC) close() {
	if rpc.conn != nil {
		_ = rpc.conn.Close()
	}
	select {
	case <-rpc.finished:
	case <-time.After(time.Second):
		_ = rpc.process.Kill()
		<-rpc.finished
	}
}

// The desktop core dials the host. Both peers authenticate before exchanging
// JSON-RPC messages, using the nonce proofs defined by concord-ipc/1.
func (rpc *concordRPC) authenticate(key []byte) error {
	if err := rpc.conn.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		return err
	}
	theirs, err := rpc.readFrame(16)
	if err != nil || len(theirs) != 16 {
		return errors.New("Concord IPC 握手失败。")
	}
	var ours [16]byte
	rand.Read(ours[:])
	proof := func(role byte) []byte {
		mac := hmac.New(sha256.New, key)
		mac.Write([]byte("concord-ipc/1"))
		mac.Write([]byte{role})
		mac.Write(theirs)
		mac.Write(ours[:])
		return mac.Sum(nil)
	}
	if err := rpc.writeFrame(append(ours[:], proof(2)...)); err != nil {
		return err
	}
	received, err := rpc.readFrame(32)
	if err != nil || !hmac.Equal(proof(1), received) {
		return errors.New("Concord IPC 身份验证失败。")
	}
	return rpc.conn.SetDeadline(time.Time{})
}

func (rpc *concordRPC) readFrame(limit uint32) ([]byte, error) {
	var size uint32
	if err := binary.Read(rpc.conn, binary.LittleEndian, &size); err != nil {
		return nil, err
	}
	if size > limit {
		return nil, errors.New("Concord 返回的消息超出大小上限。")
	}
	data := make([]byte, size)
	_, err := io.ReadFull(rpc.conn, data)
	return data, err
}

func (rpc *concordRPC) writeFrame(data []byte) error {
	framed := make([]byte, 4, 4+len(data))
	binary.LittleEndian.PutUint32(framed, uint32(len(data)))
	_, err := rpc.conn.Write(append(framed, data...))
	return err
}

func (rpc *concordRPC) read() (message rpcMessage, err error) {
	frame, err := rpc.readFrame(maxRPCFrame)
	if err == nil {
		err = json.Unmarshal(frame, &message)
	}
	return message, err
}

func (rpc *concordRPC) request(id int, method string, params any) error {
	envelope := map[string]any{"jsonrpc": "2.0", "method": method, "params": params}
	if id != 0 {
		envelope["id"] = id
	}
	data, err := json.Marshal(envelope)
	if err != nil {
		return err
	}
	return rpc.writeFrame(data)
}

func (rpc *concordRPC) call(method string, params any, result any) error {
	rpc.nextID++
	id := rpc.nextID
	if err := rpc.conn.SetDeadline(time.Now().Add(concordRPCTimeout)); err != nil {
		return err
	}
	defer rpc.conn.SetDeadline(time.Time{})
	if err := rpc.request(id, method, params); err != nil {
		return err
	}
	for {
		message, err := rpc.read()
		if err != nil {
			return err
		}
		if message.ID != id {
			if err := rpc.receive(message); err != nil {
				return err
			}
			continue
		}
		if len(message.Error) > 0 && string(message.Error) != "null" {
			return errors.New("Concord 未能完成请求：" + method)
		}
		if result != nil {
			return json.Unmarshal(message.Result, result)
		}
		return nil
	}
}

func (rpc *concordRPC) initialize(home string) (string, error) {
	var hello struct {
		Server struct {
			Version string `json:"version"`
		} `json:"server"`
	}
	if err := rpc.call("core.hello", map[string]any{
		"protocol": map[string]int{"min": 1, "max": 1},
		"client":   map[string]string{"name": "Lgclash", "version": "0.1"},
	}, &hello); err != nil {
		return "", err
	}
	if err := rpc.call("core.init", map[string]string{"home": home}, nil); err != nil {
		return "", err
	}
	return hello.Server.Version, nil
}

func (rpc *concordRPC) receive(message rpcMessage) error {
	if message.Method != "$/event" || rpc.logs == 0 {
		return nil
	}
	var batch struct {
		Sub  uint64 `json:"sub"`
		Data []struct {
			Level string `json:"level"`
			Text  string `json:"text"`
			Time  int64  `json:"time"`
		} `json:"data"`
	}
	if err := json.Unmarshal(message.Params, &batch); err != nil || batch.Sub != rpc.logs {
		return err
	}
	for _, line := range batch.Data {
		emit(event{Kind: "log", Level: line.Level, Message: line.Text, Time: line.Time})
	}
	return rpc.request(0, "$/credit", map[string]uint64{"sub": batch.Sub, "n": 1})
}
