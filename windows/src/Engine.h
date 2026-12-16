#pragma once

#include "TunService.h"

#include <QJsonArray>
#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QTimer>
#include <functional>
#include <memory>

class Profiles;
class QProcess;
struct RuntimeFile;

// Owns the controller secret and the process lifetime. Only EngineBridge may
// translate UI actions into the restricted set of controller requests.
class Engine final : public QObject {
    Q_OBJECT
public:
    explicit Engine(Profiles *profiles, QObject *parent = nullptr);
    ~Engine() override;

    bool running() const { return m_running; }
    bool busy() const { return m_busy; }
    bool testing() const { return m_probeOnly; }
    bool systemProxy() const { return (m_running && m_systemProxy) || m_restorePending; }
    bool tun() const { return m_running && m_tunReady; }
    int port() const { return m_port; }
    QString mode() const { return m_mode; }
    QString error() const { return m_error; }
    QString version() const { return m_version; }
    qint64 startedAt() const { return m_startedAt; }
    void stop();
    static bool prepareHome(const QString &home, QString *error);

signals:
    void stateChanged();
    void configChanged();
    void errorChanged();

private:
    friend class EngineBridge;
    Profiles *m_profiles;
    QProcess *m_core = nullptr;
    void *m_job = nullptr;
    std::shared_ptr<RuntimeFile> m_runtime;
    QNetworkAccessManager m_api, m_probes;
    QTimer m_timeout;
    TunService m_tunnel;
    ProfileConfig::TunOptions m_network;
    quint64 m_serial = 0;
    qint64 m_startedAt = 0;
    int m_port = 7897, m_controllerPort = 0;
    bool m_systemProxy = false, m_restorePending = false, m_tun = false, m_tunReady = false;
    bool m_running = false, m_busy = false, m_probeOnly = false;
    QString m_mode = QStringLiteral("rule");
    QString m_secret, m_error;
    QString m_version = QStringLiteral("v1.19.35");
    QJsonArray m_logs;

    using Response = std::function<void(bool, const QByteArray &)>;
    QNetworkRequest controllerRequest(const QByteArray &path) const;
    void request(const QByteArray &method, const QByteArray &path, Response callback,
                 const QJsonObject &body = {}, bool probe = false);
    void begin(bool probeOnly);
    void launch(const QString &home);
    void awaitController();
    void applySelections();
    void connected();
    bool restoreProxy();
    void readLogs();
    void log(const QString &level, const QString &message);
    void clearError();
    void report(const QString &message);
    void fail(const QString &message);
};
