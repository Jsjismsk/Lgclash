#pragma once

#include <QHash>
#include <QJsonObject>
#include <QObject>
#include <QTimer>
#include <functional>

class Engine;
class Profiles;

class EngineBridge final : public QObject {
public:
    using Reply = std::function<void(QJsonValue value, QString error)>;

    explicit EngineBridge(Engine *engine, Profiles *profiles, QObject *parent = nullptr);
    bool dispatch(const QString &action, const QJsonObject &args, Reply reply);
    QJsonObject status() const;

private:
    Engine *m_engine;
    Profiles *m_profiles;
    Reply m_start;
    QTimer m_probeIdle;
    QString m_probeProfile;
    QList<QPair<QString, Reply>> m_waiting;
    QHash<quint64, Reply> m_pending;
    quint64 m_nextId = 0;
    bool m_switching = false;

    void start(const QJsonObject &args, Reply reply);
    void stateChanged();
    void testProxy(const QJsonObject &args, Reply reply);
    void measure(const QString &name, Reply reply);
    void request(const QByteArray &method, const QByteArray &path, Reply reply,
                 const QJsonObject &body = {}, bool probe = false);
    void complete(quint64 id, const QJsonValue &value, const QString &error);
};
