#pragma once

#include "Win.h"
#include <sddl.h>

namespace LgTun {
// The operator may only send and receive bytes. GENERIC_WRITE would also
// grant FILE_CREATE_PIPE_INSTANCE, which is never needed by a client.
inline Handle serverPipe(const wchar_t *name, const std::wstring &owner)
{
    const auto acl = L"D:P(A;;GA;;;SY)(A;;0x0012008b;;;" + owner + L")";
    PSECURITY_DESCRIPTOR desc = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(acl.c_str(), SDDL_REVISION_1, &desc, nullptr))
        return Handle();
    SECURITY_ATTRIBUTES sa{sizeof(sa), desc, FALSE};
    Handle pipe(CreateNamedPipeW(name, PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
                    PIPE_TYPE_MESSAGE | PIPE_READMODE_MESSAGE | PIPE_NOWAIT | PIPE_REJECT_REMOTE_CLIENTS,
                    1, 256, 256, 1000, &sa));
    LocalFree(desc);
    return pipe;
}

inline Handle clientPipe(const wchar_t *name)
{
    return Handle(CreateFileW(name, FILE_READ_DATA | FILE_WRITE_DATA | SYNCHRONIZE,
                0, nullptr, OPEN_EXISTING, SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, nullptr));
}

inline bool connected(HANDLE pipe)
{
    // The first successful nonblocking ConnectNamedPipe can merely mean the
    // instance has started listening. Require an actual client process.
    if (ConnectNamedPipe(pipe, nullptr)) {
        ULONG pid = 0;
        return GetNamedPipeClientProcessId(pipe, &pid) && pid;
    }
    const DWORD error = GetLastError();
    if (error == ERROR_NO_DATA) DisconnectNamedPipe(pipe);
    return error == ERROR_PIPE_CONNECTED;
}

inline bool sendCode(HANDLE pipe, std::uint32_t value)
{
    DWORD n = 0;
    return WriteFile(pipe, &value, sizeof(value), &n, nullptr) && n == sizeof(value);
}

inline bool sendRequest(HANDLE pipe, DWORD expectedPid, const Request &request)
{
    DWORD n = 0;
    ULONG actual = 0;
    return request.valid() && expectedPid && GetNamedPipeServerProcessId(pipe, &actual)
        && expectedPid == actual && WriteFile(pipe, &request, sizeof(request), &n, nullptr)
        && n == sizeof(request);
}
}
