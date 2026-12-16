#include "Engine.h"
#include "Profiles.h"
#include "ProfileConfig.h"
#include "SystemProxy.h"

#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QHttp1Configuration>
#include <QJsonArray>
#include <QJsonDocument>
#include <QNetworkProxy>
#include <QNetworkReply>
#include <QProcess>
#include <QRandomGenerator>
#include <QStandardPaths>
#include <QTcpServer>
#include <QDateTime>
#include <QUuid>
#include <QtEndian>
#include <QtConcurrent/QtConcurrentRun>
#include <winsock2.h>
#include <qt_windows.h>
#include <iphlpapi.h>

struct RuntimeFile {
    QString path;
    ProfileConfig::TunOptions network;
    ~RuntimeFile() { QFile::remove(path); }
};

namespace {
constexpr int probeLimit = 20;

QString executable()
{
    return QCoreApplication::applicationDirPath() + "/mihomo.exe";
}

HANDLE createJob(qint64 pid)
{
    // A killed or crashed GUI must not leave Mihomo or a TUN adapter running.
    HANDLE job = CreateJobObjectW(nullptr, nullptr);
    if (!job)
        return nullptr;
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION info{};
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    HANDLE process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, FALSE, DWORD(pid));
    const bool ok = process &&
        SetInformationJobObject(job, JobObjectExtendedLimitInformation, &info, sizeof(info)) &&
        AssignProcessToJobObject(job, process);
    if (process)
        CloseHandle(process);
    if (ok)
        return job;
    CloseHandle(job);
    return nullptr;
}

// A free port can be claimed by another process while configuration is being
// prepared. Check the actual listeners before sending a secret or routing traffic.
bool ownsListeners(qint64 processId, int controllerPort, int mixedPort)
{
    DWORD size = 0;
    if (GetExtendedTcpTable(nullptr, &size, FALSE, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0)
        != ERROR_INSUFFICIENT_BUFFER)
        return false;
    QByteArray buffer(size, Qt::Uninitialized);
    auto table = reinterpret_cast<MIB_TCPTABLE_OWNER_PID *>(buffer.data());
    if (GetExtendedTcpTable(table, &size, FALSE, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0) != NO_ERROR)
        return false;
    bool api = false, mixed = !mixedPort;
    for (DWORD i = 0; i < table->dwNumEntries; ++i) {
        const auto &row = table->table[i];
        if (row.dwOwningPid != processId || qFromBigEndian<quint32>(row.dwLocalAddr) != 0x7f000001)
            continue;
        const int port = qFromBigEndian<quint16>(quint16(row.dwLocalPort));
        api |= port == controllerPort;
        mixed |= port == mixedPort;
    }
    return api && mixed;
}

QByteArray proxyPath(const QString &name)
{
    return "/proxies/" + QUrl::toPercentEncoding(name);
}

QJsonObject decode(const QByteArray &data)
{
    return QJsonDocument::fromJson(data).object();
}
}

Engine::Engine(Profiles *profiles, QObject *parent) : QObject(parent), m_profiles(profiles)
{
    m_api.setProxy(QNetworkProxy::NoProxy);
    m_probes.setProxy(QNetworkProxy::NoProxy);
    m_timeout.setSingleShot(true);
    connect(&m_timeout, &QTimer::timeout, this, [this] {
        fail("Mihomo 启动超时，请检查代理端口、配置和日志。");
    });
    connect(qApp, &QCoreApplication::aboutToQuit, this, &Engine::stop);
    connect(&m_tunnel, &TunService::interrupted, this, [this] {
        fail("TUN 服务意外停止，已断开代理。");
    });
    restoreProxy();
}

Engine::~Engine()
{
    stop();
}

bool Engine::prepareHome(const QString &home, QString *error)
{
    if (!QDir().mkpath(home)) {
        *error = "无法创建 Mihomo 工作目录。";
        return false;
    }
    const auto bundle = QCoreApplication::applicationDirPath() + "/geo/";
    for (const QString name : {"GeoSite.dat", "GeoIP.dat", "Country.mmdb"}) {
        const QString target = QDir(home).filePath(name);
        if (!QFile::exists(target) && QFile::exists(bundle + name) && !QFile::copy(bundle + name, target)) {
            *error = "无法复制内置分流数据库 " + name;
            return false;
        }
    }
    return true;
}

void Engine::begin(bool probeOnly)
{
    clearError();
    if (m_restorePending && !restoreProxy())
        return;
    if (m_profiles->currentYaml().isEmpty())
        return fail("请先导入并选择一份配置。");
    if (!QFile::exists(executable()))
        return fail("缺少 mihomo.exe，请检查应用文件是否完整。");
    const bool tun = !probeOnly && m_tun;
    if (m_tunnel.managing())
        return fail("正在管理 TUN 服务，请稍候。");
    if (tun && TunService::state() != "ready")
        return fail("请先在设置中安装或修复 TUN 服务。");
    const int mixedPort = probeOnly ? 0 : m_port;
    QTcpServer mixed, api;
    mixed.setProxy(QNetworkProxy::NoProxy);
    api.setProxy(QNetworkProxy::NoProxy);
    if (mixedPort && !mixed.listen(QHostAddress::LocalHost, quint16(mixedPort)))
        return fail(QString("端口 %1 不可用，请在网络设置中更换端口。").arg(mixedPort));
    if (!api.listen(QHostAddress::LocalHost))
        return fail("无法分配本机控制端口。");
    m_controllerPort = api.serverPort();
    ProfileConfig::TunOptions network;
    if (tun) {
        QString error;
        network = TunService::network(&error);
        if (!error.isEmpty()) return fail(error);
    }
    auto random = QRandomGenerator::system();
    m_secret.clear();
    for (int i = 0; i < 4; ++i)
        m_secret += QStringLiteral("%1").arg(random->generate64(), 16, 16, QChar('0'));
    m_probeOnly = probeOnly;
    m_busy = true;
    if (!probeOnly) {
        m_profiles->setRuntimeActive(true);
        m_logs = {};
    }
    const auto serial = ++m_serial;
    const QString home = QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation)
                       + "/runtime/" + m_profiles->currentId();
    m_runtime = std::make_shared<RuntimeFile>();
    m_runtime->network = network;
    m_runtime->path = home + "/session-" + QUuid::createUuid().toString(QUuid::WithoutBraces) + ".yaml";
    // The worker owns the temporary file until the write completes, even if cancelled.
    auto prepare = [home, runtime = m_runtime, source = m_profiles->currentYaml(),
                    mixedPort, controller = m_controllerPort, secret = m_secret, mode = m_mode, tun] {
        QString error;
        if (!prepareHome(home, &error) ||
            !ProfileConfig::writeRuntime(source, runtime->path, mixedPort, controller, secret, mode, tun,
                                         &error, &runtime->network))
            return error.isEmpty() ? QString("生成运行配置失败。") : error;
        return QString();
    };
    QtConcurrent::run(prepare).then(this, [this, serial, home](const QString &error) {
        if (serial != m_serial)
            return;
        if (!error.isEmpty())
            return fail(error);
        m_network = m_runtime->network;
        launch(home);
    });
    emit stateChanged();
}

void Engine::launch(const QString &home)
{
    m_core = new QProcess(this);
    m_core->setProcessChannelMode(QProcess::MergedChannels);
    m_core->setWorkingDirectory(home);
    m_core->setCreateProcessArgumentsModifier([](QProcess::CreateProcessArguments *args) {
        args->flags |= CREATE_NO_WINDOW;
    });
    connect(m_core, &QProcess::readyReadStandardOutput, this, &Engine::readLogs);
    connect(m_core, &QProcess::errorOccurred, this, [this](QProcess::ProcessError error) {
        if (error == QProcess::FailedToStart)
            fail("无法启动 mihomo.exe，请检查应用文件和权限。");
    });
    connect(m_core, &QProcess::finished, this, [this] {
        readLogs();
        fail("Mihomo 意外退出，请检查日志。");
    });
    connect(m_core, &QProcess::started, this, [this] {
        m_job = createJob(m_core->processId());
        if (!m_job)
            return fail("无法管理 Mihomo 子进程，已取消连接。");
        m_timeout.start(30000);
        awaitController();
    });
    m_core->start(executable(), {"-d", home, "-f", m_runtime->path});
}

QNetworkRequest Engine::controllerRequest(const QByteArray &path) const
{
    QNetworkRequest req(QUrl::fromEncoded("http://127.0.0.1:" + QByteArray::number(m_controllerPort) + path));
    req.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    req.setRawHeader("Authorization", "Bearer " + m_secret.toLatin1());
    return req;
}

void Engine::request(const QByteArray &method, const QByteArray &path, Response callback,
                     const QJsonObject &body, bool probe)
{
    auto req = controllerRequest(path);
    req.setTransferTimeout(probe ? 8500 : 4000);
    if (probe) {
        QHttp1Configuration limits;
        limits.setNumberOfConnectionsPerHost(probeLimit);
        req.setHttp1Configuration(limits);
    }
    QByteArray data;
    if (!body.isEmpty()) {
        req.setHeader(QNetworkRequest::ContentTypeHeader, "application/json");
        data = QJsonDocument(body).toJson(QJsonDocument::Compact);
    }
    QNetworkAccessManager &client = probe ? m_probes : m_api;
    auto reply = method == "GET" ? client.get(req) : client.sendCustomRequest(req, method, data);
    connect(reply, &QNetworkReply::finished, this, [this, reply, serial = m_serial, callback] {
        reply->deleteLater();
        if (serial != m_serial)
            return;
        int status = reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        const bool ok = reply->error() == QNetworkReply::NoError && status >= 200 && status < 300;
        callback(ok, ok ? reply->readAll() : QByteArray());
    });
}

void Engine::awaitController()
{
    const auto retry = [this, serial = m_serial] {
        QTimer::singleShot(180, this, [this, serial] {
            if (serial == m_serial)
                awaitController();
        });
    };
    if (!ownsListeners(m_core->processId(), m_controllerPort, m_probeOnly ? 0 : m_port))
        return retry();
    request("GET", "/version", [this, retry](bool ok, const QByteArray &data) {
        const auto version = decode(data)["version"].toString();
        if (!ok || version.isEmpty())
            return retry();
        m_version = version;
        request("GET", "/configs", [this, retry](bool ok, const QByteArray &response) {
            const auto config = decode(response);
            if (!ok || config["mixed-port"].toInt(-1) != (m_probeOnly ? 0 : m_port) ||
                config["tun"].toObject()["enable"].toBool())
                return retry();
            m_runtime.reset();
            applySelections();
        });
    });
}

void Engine::applySelections()
{
    const auto picks = m_profiles->selections();
    if (picks.isEmpty())
        return connected();
    auto remaining = std::make_shared<qsizetype>(picks.size());
    for (auto it = picks.begin(); it != picks.end(); ++it) {
        request("PUT", proxyPath(it.key()), [this, remaining, group = it.key()](bool ok, const QByteArray &) {
            if (!ok)
                log("warning", "未能恢复策略组的手选节点：" + group);
            if (--*remaining == 0)
                connected();
        }, {{"name", it.value().toString()}});
    }
}

void Engine::connected()
{
    m_timeout.stop();
    if (m_probeOnly) {
        m_busy = false;
        emit stateChanged();
        return;
    }
    if (m_tun && !m_tunReady) {
        m_tunnel.start(quint32(m_core->processId()), m_port, m_network, [this, serial = m_serial](QString error) {
            if (m_serial != serial) return;
            if (!error.isEmpty()) return fail(error);
            m_tunReady = true;
            connected();
        });
        return;
    }
    if (m_systemProxy) {
        if (const auto error = SystemProxy::enable(m_port); !error.isEmpty()) {
            restoreProxy();
            return fail(error);
        }
    }
    m_startedAt = QDateTime::currentMSecsSinceEpoch();
    m_profiles->setMixedPort(m_port);
    m_running = true;
    m_busy = false;
    log("info", QString("已连接，本机 HTTP / SOCKS 端口 %1").arg(m_port));
    emit stateChanged();
}

bool Engine::restoreProxy()
{
    const auto error = SystemProxy::restore();
    m_restorePending = !error.isEmpty();
    if (m_restorePending)
        report(error);
    return !m_restorePending;
}

void Engine::stop()
{
    if (!m_running && !m_busy && !m_probeOnly) {
        if (m_restorePending)
            restoreProxy();
        return;
    }
    ++m_serial;
    m_timeout.stop();
    m_tunnel.stop();
    for (auto client : {&m_api, &m_probes}) {
        for (auto reply : client->findChildren<QNetworkReply *>()) {
            if (!reply->isFinished())
                reply->abort();
        }
        client->clearAccessCache();
    }
    if (m_running && m_systemProxy)
        restoreProxy();
    if (m_core) {
        m_core->disconnect(this);
        if (m_core->state() != QProcess::NotRunning) {
            m_core->kill();
            m_core->waitForFinished(1500);
        }
        m_core->deleteLater();
        m_core = nullptr;
    }
    if (m_job) {
        CloseHandle(m_job);
        m_job = nullptr;
    }
    m_runtime.reset();
    m_secret.clear();
    if (m_running)
        log("info", "已断开代理。");
    m_busy = m_running = m_probeOnly = m_tunReady = false;
    m_startedAt = 0;
    m_profiles->setRuntimeActive(false);
    m_profiles->setMixedPort(0);
    emit stateChanged();
}

void Engine::readLogs()
{
    while (m_core->canReadLine()) {
        QString line = QString::fromUtf8(m_core->readLine()).trimmed();
        if (line.isEmpty() || line.contains(m_secret))
            continue;
        QString level = "info";
        const auto key = line.indexOf(" level=");
        if (key >= 0) {
            level = line.mid(key + 7).section(' ', 0, 0);
            if (level == "fatal")
                level = "error";
        }
        if (const auto msg = line.indexOf(" msg=\""); msg >= 0) {
            line = line.mid(msg + 6);
            if (line.endsWith('"'))
                line.chop(1);
        }
        // Never expose a provider or subscription URL in the visible log.
        if (!line.contains("://"))
            log(level, line);
    }
}

void Engine::log(const QString &level, const QString &message)
{
    m_logs.append(QJsonObject{{"time", QDateTime::currentMSecsSinceEpoch()},
                              {"level", level}, {"message", message.left(2048)}});
    if (m_logs.size() > 400)
        m_logs.removeFirst();
}

void Engine::clearError()
{
    if (!m_error.isEmpty()) {
        m_error.clear();
        emit errorChanged();
    }
}

void Engine::report(const QString &message)
{
    m_error = message;
    log("error", message);
    emit errorChanged();
}

void Engine::fail(const QString &message)
{
    report(message);
    stop();
}
