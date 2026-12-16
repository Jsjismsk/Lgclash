#pragma once

#include "ProfileConfig.h"

#include <QJsonObject>
#include <QObject>

// React owns the workspace model. The engine gets a snapshot of the effective
// configuration and per-profile choices, never a persistent plaintext file.
class Profiles final : public QObject {
    Q_OBJECT

public:
    explicit Profiles(QObject *parent = nullptr);
    QJsonValue loadData(QString *error);
    bool saveData(const QJsonObject &data, QString *error);
    bool activate(const QString &id, const QString &config, QString *error);
    QString currentId() const { return active; }
    QByteArray currentYaml() const { return yaml; }
    QString ruleTarget() const { return preview.ruleTarget; }
    bool isGroup(const QString &name) const { return preview.groupNames.contains(name); }
    QVariantMap selections() const;
    bool selectNode(const QString &group, const QString &node);
    bool runtimeActive() const { return locked; }
    void setRuntimeActive(bool active) { locked = active; }
    int mixedPort() const { return port; }
    void setMixedPort(int value) { port = value; }

signals:
    void changed();

private:
    QJsonObject workspace;
    QVariantMap picks;
    QString active;
    QByteArray yaml;
    ProfileConfig::Preview preview;
    int port = 0;
    bool locked = false;
    bool loaded = false;

    void syncActive();
};
