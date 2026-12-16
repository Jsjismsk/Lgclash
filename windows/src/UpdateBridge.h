#pragma once

#include <QJsonObject>
#include <QNetworkAccessManager>
#include <functional>

class Profiles;

class UpdateBridge final : public QObject {
public:
    using Reply = std::function<void(QJsonValue, QString)>;
    explicit UpdateBridge(const Profiles *profiles = nullptr, QObject *parent = nullptr);
    bool dispatch(const QString &action, const QJsonObject &args, Reply reply);

private:
    friend class UpdateTest;
    struct Release {
        QString version, name;
        QUrl url;
        QByteArray sha256;
        qint64 size = 0;
        bool ready = false;
    };

    static Release newest(const QJsonArray &releases);
    static bool newer(const QString &version, const QString &current);
    static bool trustedRedirect(const QUrl &url);
    static bool verified(const Release &asset, const QString &path);
    static QString folder();
    QJsonObject status() const;
    void check(Reply reply);
    void download(Reply reply);
    void inspectFile(bool openFolder, Reply reply);
    const Profiles *profiles;
    QNetworkAccessManager network;
    Release selected;
    bool busy = false;
};
