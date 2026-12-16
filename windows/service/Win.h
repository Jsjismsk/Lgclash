#pragma once

#include "Protocol.h"
#include <windows.h>
#include <winsvc.h>
#include <string>
#include <utility>

namespace LgTun {
template<typename T, auto closeHandle>
class Unique {
    T value = nullptr;
public:
    explicit Unique(T h = nullptr) : value(h) {}
    ~Unique() { reset(); }
    Unique(const Unique &) = delete;
    Unique &operator=(const Unique &) = delete;
    Unique(Unique &&other) noexcept : value(std::exchange(other.value, nullptr)) {}
    T get() const { return value; }
    T release() { return std::exchange(value, nullptr); }
    explicit operator bool() const { return value && value != INVALID_HANDLE_VALUE; }
    void reset(T h = nullptr) {
        if (*this) closeHandle(value);
        value = h;
    }
};

using Handle = Unique<HANDLE, CloseHandle>;
using Service = Unique<SC_HANDLE, CloseServiceHandle>;

// The elevated helper must never trust ProgramFiles from an inherited environment.
inline std::wstring installRoot()
{
    wchar_t root[MAX_PATH]{};
    DWORD bytes = sizeof(root);
    if (RegGetValueW(HKEY_LOCAL_MACHINE, LR"(SOFTWARE\Microsoft\Windows\CurrentVersion)",
                     L"ProgramFilesDir", RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
                     nullptr, root, &bytes) != ERROR_SUCCESS || root[1] != L':' || root[2] != L'\\')
        return {};
    return std::wstring(root) + L"\\Lgclash.Tun";
}

inline std::wstring commandLine(const std::wstring &root)
{
    return L"\"" + root + L"\\" + helperName + L"\" " + serviceArg;
}

inline bool expectedService(SC_HANDLE service)
{
    alignas(QUERY_SERVICE_CONFIGW) unsigned char data[8192];
    auto cfg = reinterpret_cast<QUERY_SERVICE_CONFIGW *>(data);
    DWORD size = 0;
    const auto dir = installRoot();
    return !dir.empty() && QueryServiceConfigW(service, cfg, sizeof(data), &size)
        && cfg->dwServiceType == SERVICE_WIN32_OWN_PROCESS && cfg->dwStartType == SERVICE_DEMAND_START
        && cfg->lpBinaryPathName && commandLine(dir) == cfg->lpBinaryPathName
        && cfg->lpServiceStartName && _wcsicmp(cfg->lpServiceStartName, L"LocalSystem") == 0;
}
}
