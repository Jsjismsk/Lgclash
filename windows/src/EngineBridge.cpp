#include "EngineBridge.h"
#include "Engine.h"
#include "Profiles.h"
#include "SystemProxy.h"

#include <QJsonDocument>
#include <QNetworkReply>
#include <QPointer>
#include <QUuid>
#include <QtConcurrent/QtConcurrentRun>
#include <utility>

namespace {
bool validMode(const QString &mode)
{
    return mode == "rule" || mode == "global" || mode == "direct";
}

bool validName(const QString &name)
{
    return !name.isEmpty() && name != "." && name != ".." && !name.contains(QChar::Null)
           && name.toUtf8().size() <= 1024;
}

QJsonValue parse(const QByteArray &data)
{
    return QJsonDocument::fromJson(data).object();
}
}

EngineBridge::EngineBridge(Engine *engine, Profiles *profiles, QObject *parent)
    : QObject(parent), m_engine(engine), m_profiles(profiles)
{
    connect(engine, &Engine::stateChanged, this, &EngineBridge::stateChanged);
    m_trafficIdle.setSingleShot(true);
    connect(&m_trafficIdle, &QTimer::timeout, this, [this] {
        if (m_traffic) m_traffic->abort();
    });
    // The React latency queue immediately refills completed slots. Briefly retain
    // its isolated, listener-free core for the next batch on the same profile.
    m_probeIdle.setSingleShot(true);
    connect(&m_probeIdle, &QTimer::timeout, this, [this] {
        if (m_engine->testing() && m_pending.isEmpty() && m_waiting.isEmpty())
            m_engine->stop();
    });
    connect(profiles, &Profiles::changed, this, [this] {
        if (m_engine->testing())
            m_engine->stop();
    });
}

QJsonObject EngineBridge::status() const
{
    QJsonObject result{{"platform", "windows"}, {"running", m_engine->running()},
                       {"mixedPort", m_engine->port()}, {"systemProxy", m_engine->systemProxy()},
                       {"tun", m_engine->tun()}, {"mode", m_engine->mode()},
                       {"tunService", TunService::state()},
                       {"version", "Mihomo " + m_engine->version()}};
    if (m_engine->running())
        result["startedAt"] = m_engine->startedAt();
    if (!m_engine->error().isEmpty())
        result["error"] = m_engine->error();
    return result;
}

void EngineBridge::stateChanged()
{
    if (m_engine->busy())
        return;
    if (m_engine->running()) {
        if (auto reply = std::exchange(m_start, {}))
            reply(status(), {});
        return;
    }
    if (m_engine->testing()) {
        const auto waiting = std::exchange(m_waiting, {});
        for (const auto &[name, reply] : waiting)
            measure(name, reply);
        return;
    }

    // Settling all outstanding promises here prevents old sessions from
    // delivering results to a newly selected profile or to a reconnected core.
    m_probeIdle.stop();
    m_probeProfile.clear();
    const auto reason = m_engine->error().isEmpty() ? QString("配置或连接状态已更改。") : m_engine->error();
    auto start = std::exchange(m_start, {});
    const auto waiting = std::exchange(m_waiting, {});
    const auto pending = std::exchange(m_pending, {});
    if (start)
        start({}, reason);
    for (const auto &probe : waiting)
        probe.second({}, reason);
    for (const auto &reply : pending)
        reply({}, reason);
}

void EngineBridge::start(const QJsonObject &args, Reply reply)
{
    if (m_engine->testing())
        m_engine->stop();
    if (m_engine->running() || m_engine->busy() || m_start)
        return reply({}, "代理正在运行或切换。");
    const int port = args["mixedPort"].toInt();
    const QString mode = args["mode"].toString();
    const QString config = args["config"].toString();
    if (port < 1024 || port > 65535 || !validMode(mode) || config.isEmpty())
        return reply({}, "启动参数无效，请检查配置、模式和端口。");
    QString error;
    if (!m_profiles->activate(args["profileId"].toString(), config, &error))
        return reply({}, error);
    m_engine->m_port = port;
    m_engine->m_mode = mode;
    m_engine->m_tun = args["tun"].toBool();
    m_engine->m_systemProxy = args["systemProxy"].toBool();
    m_start = std::move(reply);
    m_engine->begin(false);
    // Validation failures can happen before Engine enters the busy state.
    if (m_start && !m_engine->busy())
        stateChanged();
}

void EngineBridge::request(const QByteArray &method, const QByteArray &path, Reply reply,
                           const QJsonObject &body, bool probe)
{
    const auto id = ++m_nextId;
    m_pending.insert(id, std::move(reply));
    m_engine->request(method, path, [self = QPointer(this), id, probe](bool ok, const QByteArray &data) {
        if (!self)
            return;
        if (!ok)
            return self->complete(id, {}, probe ? "节点测速失败。" : "Mihomo 请求失败，请重试。");
        if (data.size() < 65536)
            return self->complete(id, data.isEmpty() ? QJsonValue() : parse(data), {});
        // The web frontend already samples once per second for both the graph
        // and the connections page. No second C++ polling loop is needed.
        QtConcurrent::run(parse, data).then(self.data(), [self, id](QJsonValue result) {
            if (self)
                self->complete(id, result, {});
        });
    }, body, probe);
}

// Mihomo streams one small JSON record per second. Only the connections
// view needs /connections with every hostname, chain, and traffic counter.
void EngineBridge::readTotals(Reply reply)
{
    m_trafficReaders.append(std::move(reply));
    m_trafficIdle.start(4500);
    if (m_traffic) return;
    auto req = m_engine->controllerRequest("/traffic");
    req.setTransferTimeout(4000);
    auto *stream = m_traffic = m_engine->m_api.get(req);
    stream->setReadBufferSize(8192);
    connect(stream, &QNetworkReply::readyRead, this, [this, stream] {
        while (stream->canReadLine()) {
            const auto totals = parse(stream->readLine()).toObject();
            if (!totals["upTotal"].isDouble() || !totals["downTotal"].isDouble()) {
                stream->abort();
                return;
            }
            const QJsonObject compact{{"connections", QJsonValue::Null},
                {"uploadTotal", totals["upTotal"]}, {"downloadTotal", totals["downTotal"]}};
            for (const auto &reader : std::exchange(m_trafficReaders, {}))
                reader(compact, {});
        }
        if (stream->bytesAvailable() >= stream->readBufferSize()) stream->abort();
    });
    connect(stream, &QNetworkReply::finished, this, [this, stream] {
        stream->deleteLater();
        m_traffic = nullptr;
        m_trafficIdle.stop();
        for (const auto &reader : std::exchange(m_trafficReaders, {}))
            reader({}, "无法读取实时流量。");
    });
}

void EngineBridge::complete(quint64 id, const QJsonValue &value, const QString &error)
{
    if (auto reply = m_pending.take(id)) {
        if (m_engine->testing() && m_pending.isEmpty())
            m_probeIdle.start(750);
        reply(value, error);
    }
}

void EngineBridge::testProxy(const QJsonObject &args, Reply reply)
{
    const QString name = args["name"].toString();
    if (!validName(name))
        return reply({}, "节点名称无效。");
    if (!args.contains("profileId")) {
        if (!m_engine->running())
            return reply({}, "代理尚未启动。");
        return measure(name, std::move(reply));
    }
    const QString id = args["profileId"].toString();
    if (m_engine->running() || (m_engine->busy() && !m_engine->testing()) || id.isEmpty())
        return reply({}, "配置或连接状态已更改。");
    if (m_engine->testing() && id != m_probeProfile)
        return reply({}, "配置或连接状态已更改。");
    m_probeIdle.stop();
    if (!m_engine->testing()) {
        QString error;
        if (!m_profiles->activate(id, {}, &error))
            return reply({}, error);
        m_probeProfile = id;
        m_waiting.append({name, std::move(reply)});
        m_engine->begin(true);
        if (!m_engine->busy())
            stateChanged();
    } else if (m_engine->busy()) {
        m_waiting.append({name, std::move(reply)});
    } else {
        measure(name, std::move(reply));
    }
}

void EngineBridge::measure(const QString &name, Reply reply)
{
    const auto path = "/proxies/" + QUrl::toPercentEncoding(name) +
        "/delay?timeout=5000&url=https%3A%2F%2Fwww.gstatic.com%2Fgenerate_204";
    request("GET", path, std::move(reply), {}, true);
}

// Query only the groups on the selected path. A provider's leaf may not
// have an entry of its own in Mihomo's /proxies map.
void EngineBridge::currentNode(const QString &name, QSet<QString> seen, Reply reply)
{
    if (!m_engine->running() || name.isEmpty() || name == "PASS" || name == "PASS-RULE" ||
        name == "COMPATIBLE" || seen.contains(name))
        return reply(QJsonObject{}, {});
    if (!m_profiles->isGroup(name))
        return reply(QJsonObject{{"name", name}}, {});
    if (!validName(name))
        return reply(QJsonObject{}, {});
    seen.insert(name);
    request("GET", "/proxies/" + QUrl::toPercentEncoding(name),
            [this, seen = std::move(seen), reply = std::move(reply)](QJsonValue group, QString error) mutable {
        if (!error.isEmpty()) return reply({}, error);
        if (group["type"].toString().compare("LoadBalance", Qt::CaseInsensitive) == 0)
            return reply(QJsonObject{{"balanced", true}}, {});
        currentNode(group["now"].toString(), std::move(seen), std::move(reply));
    });
}

bool EngineBridge::dispatch(const QString &action, const QJsonObject &args, Reply reply)
{
    if (action == "status") {
        reply(status(), {});
    } else if (action == "currentNode") {
        const auto mode = m_engine->mode();
        const auto target = mode == "direct" ? QStringLiteral("DIRECT") :
                            mode == "global" ? QStringLiteral("GLOBAL") : m_profiles->ruleTarget();
        currentNode(target, {}, std::move(reply));
    } else if (action == "installTunService" || action == "removeTunService") {
        if (m_engine->running() || m_engine->busy() || m_engine->testing()) {
            reply({}, "请先断开代理，再管理 TUN 服务。");
        } else {
            m_engine->m_tunnel.manage(action == "removeTunService", [self = QPointer(this), reply](QString error) {
                if (self) reply(self->status(), error);
            });
        }
    } else if (action == "start") {
        start(args, std::move(reply));
    } else if (action == "stop") {
        m_engine->clearError();
        m_engine->stop();
        reply(status(), m_engine->error());
    } else if (action == "logs") {
        reply(m_engine->m_logs, {});
    } else if (action == "testProxy") {
        testProxy(args, std::move(reply));
    } else if (action == "setMode") {
        const auto mode = args["mode"].toString();
        if (!validMode(mode)) {
            reply({}, "未知的代理模式。");
        } else if (m_switching || m_engine->busy()) {
            reply({}, "代理正在切换。");
        } else {
            auto commit = [this, mode, reply](QJsonValue, const QString &error) {
                m_switching = false;
                if (error.isEmpty()) {
                    m_engine->m_mode = mode;
                    emit m_engine->configChanged();
                }
                reply({}, error);
            };
            if (m_engine->running()) {
                m_switching = true;
                request("PATCH", "/configs", commit, {{"mode", mode}});
            } else {
                commit({}, {});
            }
        }
    } else if (action == "setSystemProxy") {
        const bool enabled = args["enabled"].toBool();
        if (!args["enabled"].isBool() || m_engine->busy() || (enabled && !m_engine->running())) {
            reply({}, "请先启动代理。");
        } else if (enabled && m_engine->systemProxy()) {
            reply({}, {});
        } else {
            QString error;
            if (enabled)
                error = SystemProxy::enable(m_engine->port());
            else if (!m_engine->restoreProxy())
                error = m_engine->error();
            if (error.isEmpty()) {
                m_engine->m_systemProxy = enabled;
                m_engine->clearError();
                emit m_engine->configChanged();
            }
            reply({}, error);
        }
    } else if (action == "proxies" || action == "rules" || action == "connections") {
        if (m_engine->running() && action == "connections" && args["totalsOnly"].toBool()) {
            readTotals(std::move(reply));
        } else if (m_engine->running()) {
            request("GET", "/" + action.toLatin1(), std::move(reply));
        } else if (action == "proxies") {
            reply(QJsonObject{{"proxies", QJsonObject{}}}, {});
        } else if (action == "rules") {
            reply(QJsonObject{{"rules", QJsonArray{}}}, {});
        } else {
            reply(QJsonObject{{"connections", QJsonArray{}}, {"uploadTotal", 0}, {"downloadTotal", 0}}, {});
        }
    } else if (action == "closeConnection") {
        const auto id = args["id"].toString();
        if (!m_engine->running() || (args.contains("id") && QUuid::fromString(id).isNull())) {
            reply({}, "连接不存在或已关闭。");
        } else {
            request("DELETE", id.isEmpty() ? QByteArray("/connections") :
                    "/connections/" + QUrl::toPercentEncoding(id), std::move(reply));
        }
    } else if (action == "selectProxy") {
        const auto group = args["group"].toString(), name = args["name"].toString();
        if (!m_engine->running() || !validName(group) || !validName(name)) {
            reply({}, "代理未启动或节点名称无效。");
        } else {
            request("PUT", "/proxies/" + QUrl::toPercentEncoding(group),
                    [this, reply, group, name](QJsonValue, const QString &error) {
                        if (error.isEmpty() && !m_profiles->selectNode(group, name))
                            return reply({}, "节点已切换，但无法保存本次选择。");
                        reply({}, error);
                    }, {{"name", name}});
        }
    } else if (action == "setFailoverGroup") {
        reply({}, "Windows 版暂不支持手动组故障切换，可使用配置内的 fallback 策略组。");
    } else {
        return false;
    }
    return true;
}
