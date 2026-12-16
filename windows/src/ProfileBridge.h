#pragma once

#include <QDeadlineTimer>
#include <QJsonObject>
#include <QNetworkAccessManager>
#include <functional>

class Profiles;

class ProfileBridge final : public QObject {
public:
    using Reply = std::function<void(QJsonValue value, QString error)>;
    explicit ProfileBridge(Profiles *profiles, QObject *parent = nullptr);
    bool dispatch(const QString &action, const QJsonObject &args, Reply reply);

private:
    Profiles *profiles;
    void fetch(const QUrl &url, QNetworkAccessManager *network, QJsonObject meta, Reply reply,
               QDeadlineTimer deadline, int redirects);
    void normalize(const QByteArray &data, const QJsonObject &meta,
                   const QJsonObject &overrides, Reply reply);
};
