#include "TunService.h"
#include "../service/Pipe.h"
#include "HelperDigest.h"

#include <QCoreApplication>
#include <QCryptographicHash>
#include <QDir>
#include <QNetworkProxy>
#include <QTcpServer>
#include <QUdpSocket>
#include <QtConcurrent/QtConcurrentRun>
#include <winsock2.h>
#include <iphlpapi.h>
#include <shellapi.h>
#include <vector>

namespace {
using namespace LgTun;

Service openService(DWORD *error = nullptr)
{
    Service manager(OpenSCManagerW(nullptr, nullptr, SC_MANAGER_CONNECT));
    if (!manager) return Service();
    Service svc(OpenServiceW(manager.get(), serviceName,
                             SERVICE_QUERY_CONFIG | SERVICE_QUERY_STATUS | SERVICE_START));
    if (!svc && error) *error = GetLastError();
    return svc;
}

bool query(SC_HANDLE service, SERVICE_STATUS_PROCESS &status)
{
    DWORD n = 0;
    return QueryServiceStatusEx(service, SC_STATUS_PROCESS_INFO, reinterpret_cast<BYTE *>(&status),
                                sizeof(status), &n);
}

QString manageHelper(bool remove)
{
    const auto path = QDir::toNativeSeparators(QCoreApplication::applicationDirPath() +
                                              "/LgclashTunService.exe").toStdWString();
    // Hold a read-only, non-delete-sharing handle through UAC and installation.
    Handle file(CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                            FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
    if (!file || GetFileType(file.get()) != FILE_TYPE_DISK)
        return "缺少 TUN 安装程序，请重新解压完整安装包。";
    QCryptographicHash digest(QCryptographicHash::Sha256);
    char buffer[65536];
    DWORD n = 0;
    while (ReadFile(file.get(), buffer, sizeof(buffer), &n, nullptr) && n)
        digest.addData(QByteArrayView(buffer, n));
    if (digest.result().toHex() != lgHelperDigest)
        return "TUN 安装程序校验失败，请重新解压完整安装包。";

    const auto co = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    SHELLEXECUTEINFOW launch{};
    launch.cbSize = sizeof(launch);
    launch.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    launch.lpVerb = L"runas";
    launch.lpFile = path.c_str();
    launch.lpParameters = remove ? L"--remove" : L"--install";
    launch.nShow = SW_HIDE;
    const bool ok = ShellExecuteExW(&launch);
    const DWORD error = ok ? 0 : GetLastError();
    if (SUCCEEDED(co)) CoUninitialize();
    Handle process(launch.hProcess);
    if (!ok || !process)
        return error == ERROR_CANCELLED ? "已取消 Windows 管理员授权。" : "无法打开 Windows 管理员授权窗口。";
    DWORD result = 0;
    if (WaitForSingleObject(process.get(), 60000) != WAIT_OBJECT_0 ||
        !GetExitCodeProcess(process.get(), &result)) return "等待 TUN 服务安装程序超时。";
    if (result)
        return QString("TUN 服务%1失败（代码 %2），请确认安装包完整并重试。")
            .arg(remove ? "卸载" : "安装").arg(result);
    return {};
}

struct Lease {
    Handle pipe;
    QString error;
};

std::shared_ptr<Lease> connectService(Request request, const std::shared_ptr<std::atomic_bool> &cancel)
{
    auto session = std::make_shared<Lease>();
    session->error = "请先在设置中安装或修复 TUN 服务。";
    auto svc = openService();
    if (!svc || !expectedService(svc.get())) return session;
    SERVICE_STATUS_PROCESS status{};
    if (!query(svc.get(), status)) return session;
    if (status.dwCurrentState == SERVICE_STOPPED && !StartServiceW(svc.get(), 0, nullptr)
        && GetLastError() != ERROR_SERVICE_ALREADY_RUNNING) return session;
    session->error = "TUN 服务未就绪，请检查其他代理或虚拟网卡。";
    const auto start = GetTickCount64();
    while (!*cancel && GetTickCount64() - start < 6000) {
        if (!query(svc.get(), status) || status.dwCurrentState == SERVICE_STOPPED) return session;
        if (status.dwCurrentState == SERVICE_RUNNING) {
            session->pipe.reset(clientPipe(pipeName).release());
            if (session->pipe) break;
        }
        Sleep(60);
    }
    if (*cancel || !session->pipe || !query(svc.get(), status)
        || !sendRequest(session->pipe.get(), status.dwProcessId, request)) return session;
    DWORD n = 0;
    session->error = "无法启用 TUN，请检查本机代理、端口及虚拟网卡是否冲突。";
    while (!*cancel && GetTickCount64() - start < 19000) {
        DWORD available = 0;
        if (!PeekNamedPipe(session->pipe.get(), nullptr, 0, nullptr, &available, nullptr)) return session;
        if (available >= sizeof(ready)) {
            std::uint32_t response = 0;
            if (ReadFile(session->pipe.get(), &response, sizeof(response), &n, nullptr) &&
                n == sizeof(response) && response == ready) session->error.clear();
            return session;
        }
        Sleep(40);
    }
    return session;
}
}

TunService::TunService()
{
    connect(&m_watch, &QTimer::timeout, this, [this] {
        DWORD available = 0;
        if (m_pipe && (!PeekNamedPipe(m_pipe, nullptr, 0, nullptr, &available, nullptr) || available)) {
            stop();
            emit interrupted();
        }
    });
}

TunService::~TunService()
{
    stop();
}

QString TunService::state()
{
    DWORD error = 0;
    auto svc = openService(&error);
    if (!svc) return error == ERROR_SERVICE_DOES_NOT_EXIST ? "missing" : "repair";
    return expectedService(svc.get()) ? "ready" : "repair";
}

ProfileConfig::TunOptions TunService::network(QString *error)
{
    ProfileConfig::TunOptions result;
    // GetBestInterface consults the local route table, without sending packets.
    DWORD index = 0;
    ULONG bytes = 0;
    if (GetBestInterface(0x01010101, &index) == NO_ERROR &&
        GetAdaptersAddresses(AF_UNSPEC, 0, nullptr, nullptr, &bytes) == ERROR_BUFFER_OVERFLOW) {
        std::vector<BYTE> table(bytes);
        auto first = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(table.data());
        if (GetAdaptersAddresses(AF_UNSPEC, 0, nullptr, first, &bytes) == NO_ERROR) {
            for (auto nic = first; nic; nic = nic->Next) {
                if (nic->IfIndex != index || nic->OperStatus != IfOperStatusUp ||
                    nic->IfType == IF_TYPE_SOFTWARE_LOOPBACK || !nic->FriendlyName) continue;
                result.interfaceName = QString::fromWCharArray(nic->FriendlyName);
                for (auto dns = nic->FirstDnsServerAddress; dns; dns = dns->Next) {
                    const QHostAddress ip(dns->Address.lpSockaddr);
                    if (ip.protocol() == QAbstractSocket::IPv4Protocol && !ip.isLoopback() && !ip.isNull())
                        result.dns << ip.toString();
                }
                break;
            }
        }
    }
    if (result.interfaceName.isEmpty() || result.interfaceName.compare("LgclashTun", Qt::CaseInsensitive) == 0) {
        *error = "未找到可用的默认网络接口，请检查网络或关闭其他 TUN 后重试。";
        return {};
    }
    QTcpServer tcp;
    QUdpSocket udp;
    tcp.setProxy(QNetworkProxy::NoProxy);
    udp.setProxy(QNetworkProxy::NoProxy);
    if (!tcp.listen(QHostAddress::LocalHost) ||
        !udp.bind(QHostAddress::LocalHost, tcp.serverPort(), QAbstractSocket::DontShareAddress)) {
        *error = "无法分配本机 DNS 端口。";
        return {};
    }
    result.dnsPort = tcp.serverPort();
    return result;
}

void TunService::manage(bool remove, Completion done)
{
    if (m_managing) return done("正在管理 TUN 服务，请稍候。");
    m_managing = true;
    QtConcurrent::run(manageHelper, remove).then(this, [this, done](const QString &error) {
        m_managing = false;
        done(error);
    });
}

void TunService::start(quint32 pid, int mixedPort, const ProfileConfig::TunOptions &options, Completion done)
{
    stop();
    LgTun::Request request;
    request.corePid = pid;
    request.mixedPort = mixedPort;
    request.dnsPort = options.dnsPort;
    request.mtu = options.mtu;
    if (!request.valid()) return done("TUN 参数无效。");
    m_cancel = std::make_shared<std::atomic_bool>(false);
    QtConcurrent::run(connectService, request, m_cancel).then(this,
        [this, done, cancel = m_cancel](std::shared_ptr<Lease> result) {
            if (*cancel) return;
            if (!result->error.isEmpty()) return done(result->error);
            m_pipe = result->pipe.release();
            m_watch.start(500);
            done({});
        });
}

void TunService::stop()
{
    if (m_cancel) *m_cancel = true;
    m_watch.stop();
    if (m_pipe) {
        if (LgTun::sendCode(m_pipe, LgTun::release)) {
            // Bound the teardown wait so a dead service cannot hang application exit.
            for (int i = 0; i < 60; ++i) {
                DWORD available = 0;
                if (!PeekNamedPipe(m_pipe, nullptr, 0, nullptr, &available, nullptr) || available) break;
                Sleep(10);
            }
        }
        CloseHandle(std::exchange(m_pipe, nullptr));
    }
}
