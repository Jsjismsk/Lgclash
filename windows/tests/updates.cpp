#include "UpdateBridge.h"
#include "Profiles.h"

#include <QCryptographicHash>
#include <QFile>
#include <QJsonArray>
#include <QNetworkProxy>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryDir>
#include <QTest>

class UpdateTest : public QObject {
    Q_OBJECT
    static QJsonObject release(const QString &version, bool draft = false, bool digest = true,
                               const QString &host = "github.com") {
        const auto name = "Lgclash-Windows-x64-v" + version + ".zip";
        const auto tag = "v" + version;
        const auto url = "https://" + host + "/Jsjismsk/Lgclash/releases/download/" + tag + "/" + name;
        QJsonObject asset{{"name", name}, {"size", 4}, {"state", "uploaded"}, {"browser_download_url", url}};
        if (digest) asset["digest"] = "sha256:" + QString(64, 'a');
        return {{"tag_name", tag}, {"draft", draft}, {"assets", QJsonArray{asset}}};
    }

private slots:
    void connectedUpdateRoute() {
        Profiles profiles;
        UpdateBridge bridge(&profiles);
        QTcpServer proxy;
        QVERIFY(proxy.listen(QHostAddress::LocalHost));
        profiles.setMixedPort(proxy.serverPort());
        bool failed = false;
        QVERIFY(bridge.dispatch("checkUpdate", {{"port", 1}}, [&](QJsonValue, QString e) { failed = !e.isEmpty(); }));
        QCOMPARE(bridge.network.proxy().port(), proxy.serverPort());
        QTRY_VERIFY_WITH_TIMEOUT(proxy.hasPendingConnections(), 5000);
        auto *client = proxy.nextPendingConnection();
        QTRY_VERIFY_WITH_TIMEOUT(client->canReadLine(), 5000);
        QVERIFY(client->readLine().startsWith("CONNECT api.github.com:443 "));
        client->write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        client->disconnectFromHost();
        QTRY_VERIFY_WITH_TIMEOUT(failed, 5000);
        // Invalid download only checks the route. It must not contact GitHub.
        profiles.setMixedPort(0);
        QVERIFY(bridge.dispatch("downloadUpdate", {}, [](QJsonValue, QString) {}));
        QCOMPARE(bridge.network.proxy().type(), QNetworkProxy::DefaultProxy);
        QCOMPARE(bridge.network.proxy().port(), 0);
        QVERIFY(bridge.network.proxy().hostName().isEmpty());
    }

    void versions() {
        QVERIFY(UpdateBridge::newer("0.1.43-preview.10", "0.1.43-preview.2"));
        QVERIFY(UpdateBridge::newer("0.1.43", "0.1.43-preview.20"));
        QVERIFY(UpdateBridge::newer("0.2.0-preview.1", "0.1.99"));
        QVERIFY(!UpdateBridge::newer("0.1.43-preview.2", "0.1.43"));
        QVERIFY(!UpdateBridge::newer("0.1.43", "0.1.43"));
        QVERIFY(!UpdateBridge::newer("1.2.3.exe", "0.1.43"));
        QVERIFY(!UpdateBridge::newer("1.2.3", "invalid"));
    }

    void platforms() {
        QCoreApplication::setApplicationVersion("0.1.43-preview.2");
        UpdateBridge bridge;
        const auto other = QJsonObject{{"tag_name", "v1.0.0"}, {"assets",
            QJsonArray{QJsonObject{{"name", "Lgclash.dmg"}}, QJsonObject{{"name", "Lgclash.apk"}}}}};
        bridge.selected = UpdateBridge::newest({other});
        QVERIFY(!bridge.status()["published"].toBool());
        QVERIFY(!bridge.status()["available"].toBool());
        bridge.selected = UpdateBridge::newest({other, release("0.1.43-preview.3"),
            release("0.1.43-preview.12"), release("0.2.0", true), release("9.9.9", false, true, "example.invalid")});
        QCOMPARE(bridge.selected.version, "0.1.43-preview.12");
        QVERIFY(bridge.status()["published"].toBool());
        QVERIFY(bridge.status()["available"].toBool());
        QVERIFY(bridge.status()["canDownload"].toBool());
        bridge.selected = UpdateBridge::newest({release("1.0.0", false, false)});
        QVERIFY(!bridge.status()["canDownload"].toBool());
        QString error;
        QVERIFY(bridge.dispatch("downloadUpdate", {{"version", "1.0.0"}}, [&](QJsonValue, QString e) { error = e; }));
        QVERIFY(!error.isEmpty());
        QVERIFY(!bridge.dispatch("other", {}, {}));
    }

    void unifiedVersion() {
        QCoreApplication::setApplicationVersion("0.1.43-preview.2");
        UpdateBridge bridge;
        auto windows = release("0.1.44");
        windows["prerelease"] = true;
        auto wrongTag = release("4.0.0");
        wrongTag["tag_name"] = "v0.1.43";
        auto wrongAsset = wrongTag["assets"].toArray().first().toObject();
        wrongAsset["browser_download_url"] = wrongAsset["browser_download_url"].toString().replace("/v4.0.0/", "/v0.1.43/");
        wrongTag["assets"] = QJsonArray{wrongAsset};
        bridge.selected = UpdateBridge::newest({wrongTag, windows, release("0.1.45", true)});
        QCOMPARE(bridge.selected.version, "0.1.44");
        QVERIFY(bridge.status()["available"].toBool());
        QVERIFY(bridge.status()["canDownload"].toBool());
        QCoreApplication::setApplicationVersion("0.1.44");
        QVERIFY(!bridge.status()["available"].toBool());
    }

    void restrictAssetUrls() {
        QVERIFY(UpdateBridge::trustedRedirect(QUrl("https://release-assets.githubusercontent.com/test")));
        for (auto text : {"http://release-assets.githubusercontent.com/test", "https://objects.githubusercontent.com:9999/test",
                          "https://objects.githubusercontent.com.invalid/test", "https://user@objects.githubusercontent.com/test",
                          "file:///C:/archive.zip"})
            QVERIFY(!UpdateBridge::trustedRedirect(QUrl(text)));
    }

    void recheckDownload() {
        QTemporaryDir folder;
        QVERIFY(folder.isValid());
        auto asset = UpdateBridge::newest({release("1.2.3")});
        asset.sha256 = QCryptographicHash::hash("test", QCryptographicHash::Sha256);
        QFile file(folder.filePath(asset.name));
        QVERIFY(file.open(QIODevice::WriteOnly));
        file.write("test");
        file.close();
        QVERIFY(UpdateBridge::verified(asset, file.fileName()));
        ++asset.size;
        QVERIFY(!UpdateBridge::verified(asset, file.fileName()));
        --asset.size;
        QVERIFY(file.open(QIODevice::WriteOnly));
        file.write("edit");
        file.close();
        QVERIFY(!UpdateBridge::verified(asset, file.fileName()));
    }
};

QTEST_GUILESS_MAIN(UpdateTest)
#include "updates.moc"
