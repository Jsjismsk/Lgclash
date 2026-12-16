#include "Win.h"

#include <aclapi.h>
#include <sddl.h>
#include <wincrypt.h>
#include <array>
#include <functional>
#include <vector>

namespace LgTun {
std::wstring modulePath()
{
    std::wstring path(32768, L'\0');
    DWORD n = GetModuleFileNameW(nullptr, path.data(), DWORD(path.size()));
    if (!n || n >= path.size()) return {};
    path.resize(n);
    return path;
}

std::wstring processOwner(HANDLE process)
{
    HANDLE raw = nullptr;
    if (!OpenProcessToken(process, TOKEN_QUERY, &raw)) return {};
    Handle token(raw);
    alignas(TOKEN_USER) BYTE data[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE]{};
    DWORD size;
    if (!GetTokenInformation(token.get(), TokenUser, data, sizeof(data), &size)) return {};
    LPWSTR text = nullptr;
    if (!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER *>(data)->User.Sid, &text)) return {};
    std::wstring sid(text);
    LocalFree(text);
    return sid;
}

bool protectedDirectory(const std::wstring &path)
{
    const DWORD attrs = GetFileAttributesW(path.c_str());
    if (attrs == INVALID_FILE_ATTRIBUTES || !(attrs & FILE_ATTRIBUTE_DIRECTORY)
        || (attrs & FILE_ATTRIBUTE_REPARSE_POINT)) return false;
    PSID owner = nullptr;
    PACL acl = nullptr;
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    if (GetNamedSecurityInfoW(path.c_str(), SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
                              &owner, nullptr, &acl, nullptr, &descriptor) != ERROR_SUCCESS)
        return false;
    const auto trusted = [](PSID sid) {
        return IsWellKnownSid(sid, WinBuiltinAdministratorsSid) || IsWellKnownSid(sid, WinLocalSystemSid);
    };
    bool ok = owner && trusted(owner) && acl && acl->AceCount == 2;
    for (DWORD i = 0; ok && i < acl->AceCount; ++i) {
        void *entry = nullptr;
        ok = GetAce(acl, i, &entry);
        if (!ok) break;
        const auto ace = static_cast<ACCESS_ALLOWED_ACE *>(entry);
        ok = ace->Header.AceType == ACCESS_ALLOWED_ACE_TYPE &&
             (ace->Header.AceFlags & (OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE)) ==
                 (OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE) &&
             trusted(const_cast<DWORD *>(&ace->SidStart));
    }
    LocalFree(descriptor);
    return ok;
}

bool coreVerified(const std::wstring &path)
{
    static constexpr std::array<BYTE, 32> expected{
        0x91,0x25,0x2a,0x65,0xf2,0x2b,0x21,0xfe,0x91,0x85,0x87,0x2f,0x38,0xb5,0x8e,0x79,
        0x3c,0x99,0x4b,0xd2,0xa3,0x74,0x9d,0xf2,0x32,0x76,0x12,0xc8,0x27,0xee,0xf2,0x92
    };
    Handle file(CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                            FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
    if (!file || GetFileType(file.get()) != FILE_TYPE_DISK) return false;
    HCRYPTPROV provider = 0;
    HCRYPTHASH hash = 0;
    if (!CryptAcquireContextW(&provider, nullptr, nullptr, PROV_RSA_AES, CRYPT_VERIFYCONTEXT)) return false;
    bool ok = CryptCreateHash(provider, CALG_SHA_256, 0, 0, &hash);
    std::array<BYTE, 65536> buffer;
    DWORD count = 0;
    while (ok) {
        ok = ReadFile(file.get(), buffer.data(), DWORD(buffer.size()), &count, nullptr);
        if (!ok || !count) break;
        ok = CryptHashData(hash, buffer.data(), count, 0);
    }
    std::array<BYTE, 32> actual{};
    DWORD size = DWORD(actual.size());
    ok = ok && CryptGetHashParam(hash, HP_HASHVAL, actual.data(), &size, 0) && actual == expected;
    if (hash) CryptDestroyHash(hash);
    CryptReleaseContext(provider, 0);
    return ok;
}

// SERVICE_STOPPED can precede the final process exit. Keep both waits under
// the original deadline, even if teardown consumes most of it.
bool awaitServiceExit(HANDLE process, const std::function<bool()> &stopped, DWORD timeout)
{
    const auto deadline = GetTickCount64() + timeout;
    while (!stopped()) {
        if (GetTickCount64() >= deadline) return false;
        Sleep(100);
    }
    if (!process) return true;
    const auto now = GetTickCount64();
    return WaitForSingleObject(process, now < deadline ? DWORD(deadline - now) : 0) == WAIT_OBJECT_0;
}

// A process already stopping may have no usable PID. Windows can also hold
// an image or a pending deletion briefly after the process has exited.
bool retryFileOperation(const std::function<BOOL()> &operation)
{
    for (int retries = 0; ; ++retries) {
        if (operation()) return true;
        const auto error = GetLastError();
        if (retries >= 15 || (error != ERROR_SHARING_VIOLATION && error != ERROR_LOCK_VIOLATION &&
            error != ERROR_ACCESS_DENIED && error != ERROR_USER_MAPPED_FILE && error != ERROR_DIR_NOT_EMPTY))
            return false;
        Sleep(80);
    }
}

namespace {
bool createProtectedDirectory(const std::wstring &root)
{
    PSECURITY_DESCRIPTOR desc = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(
            L"O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)", SDDL_REVISION_1, &desc, nullptr))
        return false;
    SECURITY_ATTRIBUTES sa{sizeof(sa), desc, FALSE};
    bool ok = CreateDirectoryW(root.c_str(), &sa) || GetLastError() == ERROR_ALREADY_EXISTS;
    LocalFree(desc);
    return ok && protectedDirectory(root);
}

// Copy only bytes. CopyFile also copies the unprivileged source's ACL on modern
// Windows. Staged files MUST instead inherit the protected directory DACL.
bool stage(const std::wstring &source, const std::wstring &target)
{
    Handle in(CreateFileW(source.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                          FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
    LARGE_INTEGER size{};
    if (!in || GetFileType(in.get()) != FILE_TYPE_DISK || !GetFileSizeEx(in.get(), &size)
        || size.QuadPart <= 0 || size.QuadPart > 128 * 1024 * 1024) return false;
    DeleteFileW(target.c_str());
    Handle out(CreateFileW(target.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr));
    if (!out) return false;
    std::array<BYTE, 65536> buffer;
    for (;;) {
        DWORD count, written;
        if (!ReadFile(in.get(), buffer.data(), DWORD(buffer.size()), &count, nullptr)) return false;
        if (!count) return FlushFileBuffers(out.get());
        if (!WriteFile(out.get(), buffer.data(), count, &written, nullptr) || written != count) return false;
    }
}

bool stopExisting(SC_HANDLE service)
{
    SERVICE_STATUS_PROCESS info{};
    DWORD size = 0;
    if (!expectedService(service) || !QueryServiceStatusEx(service, SC_STATUS_PROCESS_INFO,
            reinterpret_cast<BYTE *>(&info), sizeof(info), &size)) return false;
    if (info.dwCurrentState == SERVICE_STOPPED) return true;
    // Capture the running process before requesting a stop. Never look up a
    // potentially reused PID from a STOP_PENDING or STOPPED status.
    Handle process;
    if (info.dwCurrentState == SERVICE_RUNNING && info.dwProcessId)
        process.reset(OpenProcess(SYNCHRONIZE, FALSE, info.dwProcessId));
    SERVICE_STATUS status{};
    if (info.dwCurrentState != SERVICE_STOP_PENDING &&
        !ControlService(service, SERVICE_CONTROL_STOP, &status) && GetLastError() != ERROR_SERVICE_NOT_ACTIVE)
        return false;
    return awaitServiceExit(process.get(), [&] {
        return QueryServiceStatus(service, &status) && status.dwCurrentState == SERVICE_STOPPED;
    }, 12000);
}
}

int manage(bool remove)
{
    const auto root = installRoot();
    if (root.empty()) return 1;
    Service manager(OpenSCManagerW(nullptr, nullptr, SC_MANAGER_CONNECT | SC_MANAGER_CREATE_SERVICE));
    if (!manager) return 2;
    Service svc(OpenServiceW(manager.get(), serviceName, SERVICE_ALL_ACCESS));
    if (!svc && GetLastError() != ERROR_SERVICE_DOES_NOT_EXIST) return 3;
    if (svc && !expectedService(svc.get())) return 4;
    if (remove) {
        if (svc && (!stopExisting(svc.get()) || !DeleteService(svc.get()))) return 5;
        svc.reset();
        if (GetFileAttributesW(root.c_str()) == INVALID_FILE_ATTRIBUTES) return 0;
        if (!protectedDirectory(root)) return 6;
        for (auto name : {helperName, L"mihomo.exe", L"owner.sid", L"service.yaml", L"cache.db",
                          L"mihomo.new", L"helper.new", L"owner.new"}) {
            const auto path = root + L"\\" + name;
            retryFileOperation([&] { return DeleteFileW(path.c_str()); });
        }
        return retryFileOperation([&] { return RemoveDirectoryW(root.c_str()); }) ? 0 : 7;
    }
    // The interactive shell still belongs to the ordinary user when UAC
    // authorises installation with a different administrator's credentials.
    DWORD pid = 0;
    if (!GetWindowThreadProcessId(GetShellWindow(), &pid)) return 8;
    Handle shell(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
    const auto owner = shell ? processOwner(shell.get()) : L"";
    const auto self = modulePath();
    if (owner.empty() || self.empty() || !createProtectedDirectory(root)) return 9;
    const auto source = self.substr(0, self.rfind(L'\\') + 1);
    if (!stage(source + L"mihomo.exe", root + L"\\mihomo.new")
        || !coreVerified(root + L"\\mihomo.new")
        || !stage(self, root + L"\\helper.new")) return 10;
    DeleteFileW((root + L"\\owner.new").c_str());
    Handle file(CreateFileW((root + L"\\owner.new").c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, 0, nullptr));
    DWORD written = 0, len = DWORD(owner.size() * sizeof(wchar_t));
    if (!file || !WriteFile(file.get(), owner.data(), len, &written, nullptr) || written != len) return 11;
    file.reset();
    if (svc && !stopExisting(svc.get())) return 12;
    auto publish = [&](const wchar_t *from, const wchar_t *to) {
        const auto staged = root + L"\\" + from;
        const auto target = root + L"\\" + to;
        return retryFileOperation([&] {
            return MoveFileExW(staged.c_str(), target.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
        });
    };
    if (!publish(L"mihomo.new", L"mihomo.exe") || !publish(L"helper.new", helperName)
        || !publish(L"owner.new", L"owner.sid")) return 13;
    if (!svc) {
        svc.reset(CreateServiceW(manager.get(), serviceName, L"Lgclash TUN", SERVICE_ALL_ACCESS,
                                 SERVICE_WIN32_OWN_PROCESS, SERVICE_DEMAND_START, SERVICE_ERROR_NORMAL,
                                 commandLine(root).c_str(), nullptr, nullptr, nullptr, nullptr, nullptr));
    }
    if (!svc) return 14;
    // The operator only gets query + start. No service reconfiguration rights.
    const auto dacl = L"D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;CCLCRP;;;" + owner + L")";
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(dacl.c_str(), SDDL_REVISION_1,
                                                               &descriptor, nullptr)) return 15;
    bool ok = SetServiceObjectSecurity(svc.get(), DACL_SECURITY_INFORMATION, descriptor);
    LocalFree(descriptor);
    return ok ? 0 : 16;
}
}
