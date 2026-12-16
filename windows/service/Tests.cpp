#include "Pipe.h"

#include <functional>
#include <iostream>

#define CHECK(expr) do { if (!(expr)) { std::cerr << #expr << '\n'; return 1; } } while (false)

namespace LgTun {
bool awaitServiceExit(HANDLE process, const std::function<bool()> &stopped, DWORD timeout);
bool retryFileOperation(const std::function<BOOL()> &operation);
}

using namespace LgTun;

static std::wstring testName(DWORD parent)
{
    return LR"(\\.\pipe\Lgclash.Test.)" + std::to_wstring(parent);
}

static bool waiting(HANDLE pipe)
{
    DWORD n = 0;
    for (int i = 0; i < 200; ++i) {
        if (!PeekNamedPipe(pipe, nullptr, 0, nullptr, &n, nullptr)) return false;
        if (n) return true;
        Sleep(10);
    }
    return false;
}

// Run as a second ordinary process. It serves only a per-test pipe and never
// contacts the SCM, requests elevation, starts a core or creates an adapter.
static int fakeService(DWORD parent)
{
    HANDLE token = nullptr;
    CHECK(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token));
    Handle ownerToken(token);
    alignas(TOKEN_USER) BYTE user[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE];
    DWORD n = 0;
    CHECK(GetTokenInformation(token, TokenUser, user, sizeof(user), &n));
    LPWSTR sid = nullptr;
    CHECK(ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER *>(user)->User.Sid, &sid));
    auto pipe = serverPipe(testName(parent).c_str(), sid);
    LocalFree(sid);
    CHECK(pipe);
    const auto deadline = GetTickCount64() + 4000;
    while (!connected(pipe.get()) && GetTickCount64() < deadline) Sleep(10);
    ULONG peer = 0;
    CHECK(GetNamedPipeClientProcessId(pipe.get(), &peer) && peer == parent);
    CHECK(waiting(pipe.get()));
    Request r;
    CHECK(ReadFile(pipe.get(), &r, sizeof(r), &n, nullptr) && n == sizeof(r) && r.valid());
    CHECK(sendCode(pipe.get(), ready));
    CHECK(waiting(pipe.get()));
    std::uint32_t command = 0;
    CHECK(ReadFile(pipe.get(), &command, sizeof(command), &n, nullptr) && command == release);
    return 0;
}

static int handshake(const Request &r)
{
    wchar_t file[32768]{};
    CHECK(GetModuleFileNameW(nullptr, file, 32768));
    const auto pid = GetCurrentProcessId();
    auto cmd = L"\"" + std::wstring(file) + L"\" --mock " + std::to_wstring(pid);
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    CHECK(CreateProcessW(file, cmd.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr,
                         nullptr, &si, &pi));
    Handle child(pi.hProcess), thread(pi.hThread);
    Handle client;
    for (int i = 0; i < 200 && !client; ++i) {
        Sleep(10);
        client.reset(clientPipe(testName(pid).c_str()).release());
    }
    if (!client) {
        const auto err = GetLastError();
        DWORD exit = 0;
        GetExitCodeProcess(child.get(), &exit);
        std::cerr << "Opening the test pipe failed, Win32 " << err << ", child " << exit << '\n';
    }
    CHECK(client);
    CHECK(!sendRequest(client.get(), pid, r));
    CHECK(sendRequest(client.get(), pi.dwProcessId, r));
    CHECK(waiting(client.get()));
    std::uint32_t reply = 0;
    DWORD n = 0;
    CHECK(ReadFile(client.get(), &reply, sizeof(reply), &n, nullptr) && n == sizeof(reply) && reply == ready);
    // Simulate SCM reporting STOPPED while the process still owns its image.
    const auto stopped = [] { return true; };
    CHECK(!awaitServiceExit(child.get(), stopped, 0));
    CHECK(sendCode(client.get(), release));
    CHECK(awaitServiceExit(child.get(), stopped, 5000));
    DWORD exit = 1;
    CHECK(GetExitCodeProcess(child.get(), &exit) && exit == 0);
    return 0;
}

static int installerWaits()
{
    // A missing process handle still requires the service to report STOPPED.
    CHECK(!awaitServiceExit(nullptr, [] { return false; }, 0));
    CHECK(awaitServiceExit(nullptr, [] { return true; }, 0));
    int calls = 0;
    CHECK(retryFileOperation([&] {
        if (++calls == 3) return TRUE;
        SetLastError(calls == 1 ? ERROR_SHARING_VIOLATION : ERROR_ACCESS_DENIED);
        return FALSE;
    }));
    CHECK(calls == 3);
    calls = 0;
    CHECK(!retryFileOperation([&] {
        ++calls;
        SetLastError(ERROR_FILE_NOT_FOUND);
        return FALSE;
    }));
    CHECK(calls == 1);
    calls = 0;
    CHECK(!retryFileOperation([&] {
        ++calls;
        SetLastError(ERROR_LOCK_VIOLATION);
        return FALSE;
    }));
    CHECK(calls > 1 && calls <= 16);
    return 0;
}

int main(int argc, char **argv)
{
    if (argc == 3 && std::string(argv[1]) == "--mock")
        return fakeService(std::stoul(argv[2]));
    Request r;
    CHECK(!r.valid());
    r.corePid = 123;
    r.mixedPort = 7897;
    r.dnsPort = 10999;
    CHECK(r.valid());
    CHECK(handshake(r) == 0);
    CHECK(installerWaits() == 0);
    const auto yaml = configuration(r);
    CHECK(yaml.find("server: 127.0.0.1, port: 7897") != std::string::npos);
    CHECK(yaml.find("127.0.0.1:10999") != std::string::npos);
    CHECK(yaml.find("MATCH,Local") != std::string::npos);
    CHECK(yaml.find("external-controller") == std::string::npos);
    CHECK(yaml.find("mixed-port") == std::string::npos);
    CHECK(yaml.find("proxy-providers") == std::string::npos);
    r.dnsPort = 0;
    CHECK(configuration(r).find("dns-mode: disabled") != std::string::npos);
    for (auto bad : {0u, 80u, 65536u, 0xffffffffu}) {
        auto input = r;
        input.mixedPort = bad;
        CHECK(configuration(input).empty());
        input = r;
        input.mtu = bad;
        CHECK(configuration(input).empty());
    }
    r.dnsPort = r.mixedPort;
    CHECK(!r.valid());
    r.dnsPort = 53;
    CHECK(!r.valid());
    r.dnsPort = 0;
    r.version = 2;
    CHECK(!r.valid());
    return 0;
}
