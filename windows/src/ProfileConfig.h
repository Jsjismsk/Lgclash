#pragma once

#include <QVariant>
#include <QJsonObject>
#include <QSet>

// Plain data only. Parsing and validation run on worker threads without GUI state.
namespace ProfileConfig {
constexpr int maxBytes = 4 * 1024 * 1024;

struct TunOptions {
    QString interfaceName;
    QStringList dns;
    int dnsPort = 0;
    int mtu = 1500;
};

struct Preview {
    QSet<QString> groupNames{"GLOBAL"};
    QString ruleTarget;
    int nodeCount = 0;
    int groupCount = 0;
    QString defaultGlobal;
};

struct Result {
    Preview preview;
    QByteArray yaml;
    QString error;
};

Result parse(const QByteArray &data, bool downloaded, const QJsonObject &overrides = {});
bool writeRuntime(const QByteArray &data, const QString &path, int mixedPort,
                  int controllerPort, const QString &secret, const QString &mode,
                  bool tun, QString *error, TunOptions *network = nullptr);
}
