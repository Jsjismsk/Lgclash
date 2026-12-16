#include <winsock2.h>
#include "Pipe.h"

#include <iphlpapi.h>
#include <sddl.h>
#include <vector>

namespace LgTun {
int manage(bool remove);
bool protectedDirectory(const std::wstring &path);
bool coreVerified(const std::wstring &path);
std::wstring processOwner(HANDLE process);
std::wstring modulePath();

namespace {
SERVICE_STATUS_HANDLE control = nullptr;
HANDLE stopEvent = nullptr;

void status(DWORD state, DWORD error = NO_ERROR)
{
    SERVICE_STATUS value{};
    value.dwServiceType = SERVICE_WIN32_OWN_PROCESS;
    value.dwCurrentState = state;
    if (state == SERVICE_RUNNING) value.dwControlsAccepted = SERVICE_ACCEPT_STOP | SERVICE_ACCEPT_SHUTDOWN;
    value.dwWin32ExitCode = error;
    if (state == SERVICE_STOP_PENDING || state == SERVICE_START_PENDING) {
        value.dwCheckPoint = 1;
        value.dwWaitHint = 10000;
    }
    SetServiceStatus(control, &value);
}

void WINAPI onControl(DWORD code)
{
    if (code == SERVICE_CONTROL_STOP || code == SERVICE_CONTROL_SHUTDOWN) {
        status(SERVICE_STOP_PENDING);
        SetEvent(stopEvent);
    }
}

std::wstring loadOwner(const std::wstring &root)
{
    Handle file(CreateFileW((root + L"\\owner.sid").c_str(), GENERIC_READ, FILE_SHARE_READ,
                            nullptr, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
    wchar_t data[256]{};
    DWORD n = 0;
    if (!file || !ReadFile(file.get(), data, sizeof(data), &n, nullptr) || n >= sizeof(data)
        || n % sizeof(wchar_t) || !n) return {};
    std::wstring sid(data, n / sizeof(wchar_t));
    if (sid.find_first_not_of(L"S-0123456789") != std::wstring::npos) return {};
    PSID parsed = nullptr;
    if (!ConvertStringSidToSidW(data, &parsed)) return {};
    LocalFree(parsed);
    return sid;
}

bool ownsPort(DWORD pid, DWORD port)
{
    DWORD size = 0;
    if (GetExtendedTcpTable(nullptr, &size, FALSE, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0)
        != ERROR_INSUFFICIENT_BUFFER) return false;
    std::vector<BYTE> storage(size);
    auto table = reinterpret_cast<MIB_TCPTABLE_OWNER_PID *>(storage.data());
    if (GetExtendedTcpTable(table, &size, FALSE, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0) != NO_ERROR)
        return false;
    for (DWORD index = 0; index < table->dwNumEntries; ++index) {
        const auto &row = table->table[index];
        if (row.dwOwningPid == pid && row.dwLocalAddr == 0x0100007f &&
            _byteswap_ushort(USHORT(row.dwLocalPort)) == port) return true;
    }
    return false;
}

struct Forwarder {
    Handle job, process, output;
    ~Forwarder() {
        job.reset();
        if (process) WaitForSingleObject(process.get(), 2000);
    }

    bool start(const std::wstring &root, const Request &request)
    {
        const auto core = root + L"\\mihomo.exe";
        const auto config = root + L"\\service.yaml";
        const auto yaml = configuration(request);
        if (yaml.empty() || !coreVerified(core)) return false;
        DeleteFileW(config.c_str());
        Handle file(CreateFileW(config.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, 0, nullptr));
        DWORD written = 0;
        if (!file || !WriteFile(file.get(), yaml.data(), DWORD(yaml.size()), &written, nullptr)
            || written != yaml.size()) return false;
        file.reset();

        job.reset(CreateJobObjectW(nullptr, nullptr));
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION info{};
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if (!job || !SetInformationJobObject(job.get(), JobObjectExtendedLimitInformation,
                                               &info, sizeof(info))) return false;
        SECURITY_ATTRIBUTES inherit{sizeof(inherit), nullptr, TRUE};
        HANDLE reader = nullptr, writer = nullptr;
        if (!CreatePipe(&reader, &writer, &inherit, 0)) return false;
        output.reset(reader);
        Handle log(writer);
        if (!SetHandleInformation(reader, HANDLE_FLAG_INHERIT, 0)) return false;
        Handle input(CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                                 &inherit, OPEN_EXISTING, 0, nullptr));
        if (!input) return false;
        STARTUPINFOW si{};
        si.cb = sizeof(si);
        si.dwFlags = STARTF_USESTDHANDLES;
        si.hStdInput = input.get();
        si.hStdOutput = si.hStdError = log.get();
        PROCESS_INFORMATION pi{};
        auto command = L"\"" + core + L"\" -d \"" + root + L"\" -f \"" + config + L"\"";
        if (!CreateProcessW(core.c_str(), command.data(), nullptr, nullptr, TRUE,
                            CREATE_NO_WINDOW | CREATE_SUSPENDED, nullptr, root.c_str(), &si, &pi)) return false;
        process.reset(pi.hProcess);
        Handle thread(pi.hThread);
        if (!AssignProcessToJobObject(job.get(), process.get()) || ResumeThread(thread.get()) == DWORD(-1)) {
            TerminateProcess(process.get(), 1);
            return false;
        }
        return true;
    }

    bool drain(bool &started)
    {
        DWORD available = 0;
        if (!PeekNamedPipe(output.get(), nullptr, 0, nullptr, &available, nullptr)) return false;
        if (!available) return true;
        char buffer[8192];
        DWORD n = 0;
        if (!ReadFile(output.get(), buffer, sizeof(buffer), &n, nullptr)) return false;
        tail.append(buffer, n);
        if (tail.find("Start TUN listening error:") != std::string::npos) return false;
        if (tail.find("[TUN] Tun adapter listening at:") != std::string::npos) started = true;
        if (tail.size() > 256) tail.erase(0, tail.size() - 256);
        return true;
    }
    std::string tail;
};

void serve(HANDLE pipe, const std::wstring &owner, const std::wstring &root)
{
    ULONG clientPid = 0;
    if (!GetNamedPipeClientProcessId(pipe, &clientPid)) return;
    Handle client(OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, clientPid));
    if (!client || processOwner(client.get()) != owner) return;
    Request request;
    DWORD n = 0;
    const auto started = GetTickCount64();
    for (;;) {
        if (ReadFile(pipe, &request, sizeof(request), &n, nullptr)) break;
        if (GetLastError() != ERROR_NO_DATA || GetTickCount64() - started > 2500 ||
            WaitForSingleObject(stopEvent, 25) != WAIT_TIMEOUT) return;
    }
    if (n != sizeof(request) || !request.valid()) return;
    Handle core(OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, request.corePid));
    DWORD clientSession = 0, coreSession = 0;
    if (!core || processOwner(core.get()) != owner || !ProcessIdToSessionId(clientPid, &clientSession) ||
        !ProcessIdToSessionId(request.corePid, &coreSession) || !clientSession || coreSession != clientSession ||
        !ownsPort(request.corePid, request.mixedPort) ||
        (request.dnsPort && !ownsPort(request.corePid, request.dnsPort))) return;
    {
        Forwarder forwarder;
        if (!forwarder.start(root, request)) return;
        const HANDLE handles[]{stopEvent, client.get(), core.get(), forwarder.process.get()};
        bool readySent = false;
        while (WaitForMultipleObjects(4, handles, FALSE, 35) == WAIT_TIMEOUT) {
            DWORD available = 0;
            if (!PeekNamedPipe(pipe, nullptr, 0, nullptr, &available, nullptr)) return;
            if (available) {
                std::uint32_t command = 0;
                if (!ReadFile(pipe, &command, sizeof(command), &n, nullptr)
                    || n != sizeof(command) || command != release) return;
                break;
            }
            bool active = false;
            if (!forwarder.drain(active)) return;
            if (!readySent && active) {
                if (!sendCode(pipe, ready)) return;
                readySent = true;
            }
            if (!readySent && GetTickCount64() - started > 12000) return;
        }
    }
    sendCode(pipe, release);
}

bool run()
{
    const auto root = installRoot();
    if (root.empty() || modulePath() != root + L"\\" + helperName || !protectedDirectory(root)) return false;
    const auto owner = loadOwner(root);
    if (owner.empty()) return false;
    auto pipe = serverPipe(pipeName, owner);
    if (!pipe) return false;
    status(SERVICE_RUNNING);
    auto idle = GetTickCount64();
    while (WaitForSingleObject(stopEvent, 60) == WAIT_TIMEOUT && GetTickCount64() - idle < 30000) {
        if (connected(pipe.get())) {
            serve(pipe.get(), owner, root);
            DisconnectNamedPipe(pipe.get());
            idle = GetTickCount64();
        }
    }
    DeleteFileW((root + L"\\service.yaml").c_str());
    return true;
}

void WINAPI serviceMain(DWORD, LPWSTR *)
{
    Handle event(CreateEventW(nullptr, TRUE, FALSE, nullptr));
    if (!event) return;
    stopEvent = event.get();
    control = RegisterServiceCtrlHandlerW(serviceName, onControl);
    if (!control) return;
    status(SERVICE_START_PENDING);
    const bool success = run();
    status(SERVICE_STOPPED, success ? NO_ERROR : ERROR_SERVICE_SPECIFIC_ERROR);
}
}
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, LPWSTR command, int)
{
    using namespace LgTun;
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (wcscmp(command, L"--install") == 0) return manage(false);
    if (wcscmp(command, L"--remove") == 0) return manage(true);
    if (wcscmp(command, serviceArg) != 0) return 17;
    SERVICE_TABLE_ENTRYW table[]{{const_cast<wchar_t *>(serviceName), serviceMain}, {nullptr, nullptr}};
    return StartServiceCtrlDispatcherW(table) ? 0 : 18;
}
