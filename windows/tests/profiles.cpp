#include "Profiles.h"
#include "ProfileBridge.h"
#include <QJsonArray>

#include <QDir>
#include <QNetworkProxy>
#include <QStandardPaths>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryDir>
#include <QTest>
#include <QUuid>

class ProfileTest : public QObject {
    Q_OBJECT
    QString dataDir;

private slots:
    void initTestCase() {
        QStandardPaths::setTestModeEnabled(true);
        QCoreApplication::setOrganizationName("LgclashTests");
        QCoreApplication::setApplicationName(QUuid::createUuid().toString(QUuid::WithoutBraces));
        dataDir = QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation);
        QVERIFY(dataDir.endsWith('/' + QCoreApplication::applicationName()));
        QVERIFY(!QFileInfo::exists(dataDir));
        QVERIFY(QFileInfo::exists(QCoreApplication::applicationDirPath() + "/mihomo.exe"));
    }


    void importAndPersist() {
        Profiles profiles;
        ProfileBridge bridge(&profiles);
        QJsonValue response;
        QString error;
        bool received = false;
        auto reply = [&](QJsonValue value, QString message) {
            response = value;
            error = message;
            received = true;
        };
        QVERIFY(!bridge.dispatch("unknown", {}, reply));
        QVERIFY(bridge.dispatch("loadData", {}, reply));
        QVERIFY(received && response.isNull() && error.isEmpty());

        const QByteArray nodes = "socks5://localhost:1080#DIRECT\nsocks5://localhost:1081#B";
        received = false;
        QVERIFY(bridge.dispatch("normalizeProfile", {{"content", QString::fromLatin1(nodes.toBase64())},
                                                       {"encoding", "base64"}}, reply));
        QTRY_VERIFY_WITH_TIMEOUT(received, 20000);
        QVERIFY2(error.isEmpty(), qPrintable(error));
        auto content = response.toObject()["content"].toString();
        QVERIFY(content.contains("DIRECT (2)"));
        QVERIFY(content.contains("MATCH,PROXY"));

        // A syntactically valid profile with an unsupported type fails Mihomo validation.
        received = false;
        QVERIFY(bridge.dispatch("normalizeProfile",
            {{"content", "proxies: [{name: Demo, type: unsupported}]"}}, reply));
        QTRY_VERIFY_WITH_TIMEOUT(received, 20000);
        QVERIFY(!error.isEmpty());

        QJsonObject overrides{{"enabled", true}, {"ipv6", "off"}, {"dnsEnabled", "on"},
            {"nameserver", "system"}, {"mtu", 1450}, {"prependRules", "DOMAIN,example.invalid,DIRECT"},
            {"yaml", "ipv6: true\ntcp-concurrent: true"}};
        received = false;
        QVERIFY(bridge.dispatch("previewProfile", {{"content", content}, {"overrides", overrides}}, reply));
        QTRY_VERIFY_WITH_TIMEOUT(received, 20000);
        QVERIFY2(error.isEmpty(), qPrintable(error));
        const auto effective = response.toObject()["content"].toString();
        QVERIFY(effective.contains("ipv6: false"));
        QVERIFY(effective.contains("tcp-concurrent: true"));
        QVERIFY(effective.contains("mtu: 1450"));
        QVERIFY(effective.contains("nameserver:"));
        QVERIFY(effective.contains("DOMAIN,example.invalid,DIRECT"));
        QVERIFY(effective.indexOf("DOMAIN,example.invalid,DIRECT") < effective.indexOf("MATCH,PROXY"));
        auto invalid = overrides;
        invalid["yaml"] = "dns: {listen: '0.0.0.0:9898'}";
        received = false;
        QVERIFY(bridge.dispatch("previewProfile", {{"content", content}, {"overrides", invalid}}, reply));
        QTRY_VERIFY_WITH_TIMEOUT(received, 20000);
        QVERIFY(!error.isEmpty());

        const auto id = QUuid::createUuid().toString(QUuid::WithoutBraces);
        const auto second = QUuid::createUuid().toString(QUuid::WithoutBraces);
        const QJsonObject first{{"id", id}, {"name", "Demo"}, {"content", content},
            {"source", "https://example.invalid?token=sensitive"}, {"overrides", overrides},
            {"effectiveConfig", effective}};
        const QJsonObject other{{"id", second}, {"name", "Routing"}, {"content", "rules: [\"MATCH,DIRECT\"]"}};
        QJsonObject data{{"profiles", QJsonArray{first, other}}, {"activeId", id}, {"preferences", QJsonObject{}}};
        QVERIFY(bridge.dispatch("saveData", {{"data", data}}, reply));
        QVERIFY2(error.isEmpty(), qPrintable(error));
        QCOMPARE(profiles.currentId(), id);
        QCOMPARE(profiles.currentYaml(), effective.toUtf8());
        QVERIFY(profiles.selectNode("PROXY", "B"));
        QCOMPARE(profiles.selections()["PROXY"].toString(), "B");
        QFile file(dataDir + "/workspace.dat");
        QVERIFY(file.open(QIODevice::ReadOnly));
        const auto encrypted = file.readAll();
        QVERIFY(!encrypted.isEmpty());
        QVERIFY(!encrypted.contains("sensitive"));
        QVERIFY(!encrypted.contains("MATCH,PROXY"));
        file.close();

        data["activeId"] = second;
        QVERIFY(bridge.dispatch("saveData", {{"data", data}}, reply));
        QVERIFY(error.isEmpty());
        QVERIFY(!profiles.activate("../invalid", content, &error));
        QVERIFY(!profiles.activate(id, {}, &error));
        QCOMPARE(profiles.currentId(), second);
        QVERIFY(profiles.selections().isEmpty());
        data["activeId"] = id;
        QVERIFY(bridge.dispatch("saveData", {{"data", data}}, reply));
        QVERIFY(error.isEmpty());

        Profiles restored;
        ProfileBridge reader(&restored);
        QVERIFY(reader.dispatch("loadData", {}, reply));
        QVERIFY2(error.isEmpty(), qPrintable(error));
        QCOMPARE(response.toObject(), data);
        QCOMPARE(restored.currentId(), id);
        QCOMPARE(restored.selections()["PROXY"].toString(), "B");
        const auto cache = dataDir + "/runtime/" + id + "/providers";
        QVERIFY(QDir().mkpath(cache));
        QFile generated(cache + "/proxy-providers-test");
        QVERIFY(generated.open(QIODevice::WriteOnly));
        generated.close();
        QFile unrelated(cache + "/user.yaml");
        QVERIFY(unrelated.open(QIODevice::WriteOnly));
        unrelated.close();
        data["profiles"] = QJsonArray{other};
        data["activeId"] = second;
        QVERIFY(reader.dispatch("saveData", {{"data", data}}, reply));
        QVERIFY(error.isEmpty());
        QVERIFY(!generated.exists());
        QVERIFY(unrelated.exists());
        QVERIFY(!QFileInfo::exists(dataDir + "/runtime/" + id + "/selections.dat"));
    }

    void runtimeRestrictions() {
        const QByteArray source = R"(base: &base
  type: socks5
  server: 127.0.0.1
  port: 1234
proxies:
  - {<<: *base, name: A}
  - {<<: *base, name: B, port: 1235}
proxy-providers:
  feed: {type: http, url: https://example.invalid/feed, path: ../user.yaml}
allow-lan: true
socks-port: 8990
external-controller: "0.0.0.0:8991"
external-ui: ../../ui
listeners: [{name: test, type: http, port: 8992}]
tun: {enable: true, mtu: 1490}
dns: {enable: false, listen: "0.0.0.0:8993"}
)";
        const auto profile = ProfileConfig::parse(source, true);
        QVERIFY2(profile.error.isEmpty(), qPrintable(profile.error));
        QCOMPARE(profile.preview.nodeCount, 2);
        QVERIFY(profile.yaml.contains("1235"));
        QTemporaryDir temp;
        const auto path = temp.filePath("test.yaml");
        QString error;
        for (const int port : {7897, 0}) {
            QVERIFY2(ProfileConfig::writeRuntime(profile.yaml, path, port, 9999, "test-token",
                                                  "rule", false, &error), qPrintable(error));
            QFile file(path);
            QVERIFY(file.open(QIODevice::ReadOnly));
            const auto yaml = file.readAll();
            QVERIFY(yaml.contains("127.0.0.1:9999"));
            QVERIFY(yaml.contains("allow-lan: false"));
            QVERIFY(!yaml.contains("0.0.0.0"));
            QVERIFY(!yaml.contains("socks-port"));
            QVERIFY(!yaml.contains("listeners"));
            QVERIFY(!yaml.contains("tun:"));
            QVERIFY(!yaml.contains("../"));
            QCOMPARE(yaml.contains("example.invalid"), port != 0);
            QCOMPARE(yaml.contains("providers/"), port != 0);
            QCOMPARE(yaml.contains("MATCH,PROXY"), port != 0);
        }
        // The unprivileged core must never itself bring up an adapter.
        ProfileConfig::TunOptions nic{"Test adapter", {"192.0.2.1"}, 19175};
        QVERIFY(ProfileConfig::writeRuntime(profile.yaml, path, 7897, 9999, "test-token",
                                             "rule", true, &error, &nic));
        QFile file(path);
        QVERIFY(file.open(QIODevice::ReadOnly));
        const auto yaml = file.readAll();
        QCOMPARE(nic.mtu, 1490);
        QCOMPARE(nic.dnsPort, 0);
        QVERIFY(!yaml.contains("tun:"));
        QVERIFY(yaml.contains("Test adapter"));
        QVERIFY(!yaml.contains("any:53"));
        file.close();
        nic.dnsPort = 19175;
        QVERIFY2(ProfileConfig::writeRuntime("rules: [\"MATCH,DIRECT\"]\n", path, 7897, 9999,
                                              "test-token", "rule", true, &error, &nic), qPrintable(error));
        QVERIFY(file.open(QIODevice::ReadOnly));
        const auto dns = file.readAll();
        QVERIFY(dns.contains("127.0.0.1:19175"));
        QVERIFY(dns.contains("192.0.2.1"));
        QVERIFY(!dns.contains("tun:"));
    }

    void shareLinks() {
        auto profile = ProfileConfig::parse(
            "ss://YWVzLTEyOC1nY206ZGVtbw@192.0.2.1:8388#A\n"
            "vless://01234567-89ab-4def-8123-456789abcdef@192.0.2.2:443?"
            "security=reality&pbk=test&sid=00123456#B\n"
            "trojan://hello%3Aworld@192.0.2.3:443#C\n", true);
        QVERIFY2(profile.error.isEmpty(), qPrintable(profile.error));
        QCOMPARE(profile.preview.nodeCount, 3);
        QVERIFY(profile.yaml.contains("aes-128-gcm"));
        QVERIFY(profile.yaml.contains("short-id: \"00123456\""));
        QVERIFY(profile.yaml.contains("password: \"hello:world\""));
        profile = ProfileConfig::parse(R"([{"name":"中文","type":"http","server":"192.0.2.4","port":8080}])", true);
        QVERIFY(profile.error.isEmpty());
        QCOMPARE(profile.preview.nodeCount, 1);
    }

    void rejectBadDownloads() {
        for (auto input : {"<html>\nhttp://127.0.0.1:443\n</html>", "proxies: []\nrules: [\"MATCH,DIRECT\"]",
                           "https://example.invalid:443/?token=example", "socks5://localhost:0",
                           "proxies: [a]\nproxies: [b]", "a: &a [*a]", "rules: [a]\n---\nrules: [b]"}) {
            QVERIFY(!ProfileConfig::parse(input, true).error.isEmpty());
        }
        QVERIFY(!ProfileConfig::parse(QByteArray(ProfileConfig::maxBytes + 1, 'a'), true).error.isEmpty());
        Profiles profiles;
        ProfileBridge bridge(&profiles);
        QString message;
        QVERIFY(bridge.dispatch("fetchProfile", {{"url", "http://example.invalid/?token=example"}},
            [&](QJsonValue, QString error) { message = error; }));
        QVERIFY(!message.isEmpty());
        QVERIFY(!message.contains("token"));
    }

    void downloadUsesActiveMixedPort() {
        // Stop at the local CONNECT handshake. No certificate changes and no
        // request to the external origin are needed to verify this route.
        QTcpServer proxy;
        proxy.setProxy(QNetworkProxy::NoProxy);
        QVERIFY(proxy.listen(QHostAddress::LocalHost, 0));
        Profiles profiles;
        profiles.setMixedPort(proxy.serverPort());
        ProfileBridge bridge(&profiles);
        QString message;
        const QString url("https://user:password@example.invalid/profile?token=sensitive");
        QVERIFY(bridge.dispatch("fetchProfile", {{"url", url}},
            [&](QJsonValue, QString error) { message = error; }));
        QTRY_VERIFY_WITH_TIMEOUT(proxy.hasPendingConnections(), 5000);
        auto *socket = proxy.nextPendingConnection();
        QTRY_VERIFY(socket->canReadLine());
        auto headers = socket->readAll();
        QVERIFY(headers.startsWith("CONNECT example.invalid:443 "));
        QVERIFY(!headers.contains("token"));
        QVERIFY(!headers.contains("sensitive"));
        QVERIFY(!headers.contains(QByteArray("user:password").toBase64()));
        socket->write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        socket->disconnectFromHost();
        QTRY_VERIFY_WITH_TIMEOUT(!message.isEmpty(), 5000);
        QVERIFY(!message.contains("sensitive"));
        QVERIFY(!message.contains("password"));
    }

    void policyIcons() {
        const auto parsed = ProfileConfig::parse(
            "proxy-groups:\n"
            "  - name: Test\n"
            "    type: select\n"
            "    icon: https://icons.example.invalid/image.png\n"
            "    proxies: [DIRECT]\n"
            "rules: [\"MATCH,Test\"]\n", false);
        QVERIFY2(parsed.error.isEmpty(), qPrintable(parsed.error));
        QVERIFY(parsed.yaml.contains("https://icons.example.invalid/image.png"));
        Profiles profiles;
        ProfileBridge bridge(&profiles);
        for (auto url : {"file:///token", "https://private:token@example.invalid/image.png",
                         "https://127.0.0.1/token", "https://[::1]/token", "https://proxy.local/token",
                         "https://gateway.internal/token", "https://example.invalid:7897/token"}) {
            QString error;
            QVERIFY(bridge.dispatch("groupIcon", {{"url", url}},
                [&](QJsonValue, QString e) { error = e; }));
            QVERIFY(!error.isEmpty());
            QVERIFY(!error.contains("token"));
        }
        QTcpServer proxy;
        proxy.setProxy(QNetworkProxy::NoProxy);
        QVERIFY(proxy.listen(QHostAddress::LocalHost, 0));
        profiles.setMixedPort(proxy.serverPort());
        QString message;
        QVERIFY(bridge.dispatch("groupIcon", {{"url", "https://icons.example.invalid/image.png?token=secret"}},
            [&](QJsonValue, QString error) { message = error; }));
        QTRY_VERIFY(proxy.hasPendingConnections());
        auto *socket = proxy.nextPendingConnection();
        QTRY_VERIFY(socket->canReadLine());
        auto headers = socket->readAll();
        QVERIFY(headers.startsWith("CONNECT icons.example.invalid:443 "));
        QVERIFY(!headers.contains("secret"));
        socket->write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        socket->disconnectFromHost();
        QTRY_VERIFY(!message.isEmpty());
        QVERIFY(!message.contains("secret"));
    }

    void cleanupTestCase() {
        if (!dataDir.isEmpty() && dataDir.endsWith('/' + QCoreApplication::applicationName()))
            QDir(dataDir).removeRecursively();
    }
};

QTEST_GUILESS_MAIN(ProfileTest)
#include "profiles.moc"
