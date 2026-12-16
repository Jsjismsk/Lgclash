#include "Engine.h"
#include "EngineBridge.h"
#include "Profiles.h"

#include <QJsonDocument>
#include <QNetworkProxy>
#include <QSettings>
#include <QStandardPaths>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryDir>
#include <QTest>
#include <QThreadPool>
#include <QUuid>

class NetworkTest : public QObject {
    Q_OBJECT
    QTemporaryDir settings;
    QString home;

    struct Result {
        QJsonValue value;
        QString error;
        int calls = 0;
    };

    static auto send(EngineBridge &bridge, const QString &action, const QJsonObject &args = {})
    {
        auto result = std::make_shared<Result>();
        if (!bridge.dispatch(action, args, [result](QJsonValue value, QString error) {
            result->value = value;
            result->error = error;
            ++result->calls;
        })) {
            result->error = "Unhandled " + action;
            ++result->calls;
        }
        return result;
    }

    static Result call(EngineBridge &bridge, const QString &action, const QJsonObject &args = {})
    {
        auto result = send(bridge, action, args);
        if (!QTest::qWaitFor([&] { return result->calls != 0; }, 15000))
            result->error = "Timed out waiting for " + action;
        return *result;
    }

    static QString selected(EngineBridge &bridge)
    {
        return call(bridge, "proxies").value["proxies"]["ROUTE"]["now"].toString();
    }

private slots:
    void initTestCase()
    {
        QVERIFY(settings.isValid());
        QStandardPaths::setTestModeEnabled(true);
        QCoreApplication::setOrganizationName("LgclashTests");
        QCoreApplication::setApplicationName(QUuid::createUuid().toString(QUuid::WithoutBraces));
        QSettings::setDefaultFormat(QSettings::IniFormat);
        QSettings::setPath(QSettings::IniFormat, QSettings::UserScope, settings.path());
        home = QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation);
        QVERIFY(home.endsWith('/' + QCoreApplication::applicationName()));
        QVERIFY(!QFileInfo::exists(home));
        QVERIFY2(QFileInfo::exists(QCoreApplication::applicationDirPath() + "/mihomo.exe"),
                 "Place the pinned Windows mihomo.exe next to network_tests.exe");
    }

    void loopback()
    {
        Profiles profiles;
        Engine engine(&profiles);
        QVERIFY(!engine.systemProxy());
        QVERIFY(!engine.tun());
        QTcpServer origin, mixed, fakeProxy;
        for (auto server : {&origin, &mixed, &fakeProxy}) {
            server->setProxy(QNetworkProxy::NoProxy);
            QVERIFY(server->listen(QHostAddress::LocalHost, 0));
        }
        const auto port = mixed.serverPort();
        EngineBridge bridge(&engine, &profiles);
        const QString profile = QStringLiteral(
            "proxies:\n"
            "  - {name: LOCAL, type: http, server: 127.0.0.1, port: %1}\n"
            "proxy-groups:\n"
            "  - {name: GlobalDefault, type: select, proxies: [LOCAL]}\n"
            "  - {name: ROUTE, type: select, proxies: [REJECT, DIRECT, LOCAL]}\n"
            "  - {name: Hidden, type: select, hidden: true, proxies: [ROUTE]}\n"
            "rules: [\"DOMAIN,example.invalid,DIRECT\", \"MATCH,Hidden\"]\n").arg(fakeProxy.serverPort());
        const QString uuid = QUuid::createUuid().toString(QUuid::WithoutBraces);
        const QJsonObject saved{{"id", uuid}, {"content", profile}, {"name", "Loopback"}};
        const QJsonObject start{{"profileId", uuid}, {"config", profile}, {"mode", "rule"},
                                {"systemProxy", false}, {"tun", false}, {"mixedPort", port}};
        QString error;
        QVERIFY2(profiles.saveData({{"profiles", QJsonArray{saved}}, {"activeId", uuid},
                                    {"preferences", QJsonObject{}}}, &error), qPrintable(error));
        QCOMPARE(call(bridge, "status").value["platform"].toString(), "windows");
        QVERIFY(call(bridge, "currentNode").value.toObject().isEmpty());
        QVERIFY(!bridge.dispatch("unknown", {}, {}));

        // An occupied port must fail without modifying any network setting.
        QVERIFY(!call(bridge, "start", start).error.isEmpty());
        QVERIFY(!profiles.runtimeActive());
        mixed.close();

        // Offline tests share an isolated core. The synthetic HTTP proxy sees
        // the request and refuses it, with no public Internet access.
        const QJsonObject local{{"profileId", uuid}, {"name", "LOCAL"}};
        auto offline = send(bridge, "testProxy", local);
        auto second = send(bridge, "testProxy", local);
        QTRY_VERIFY_WITH_TIMEOUT(fakeProxy.hasPendingConnections() || !engine.testing(), 12000);
        QVERIFY2(fakeProxy.hasPendingConnections(), qPrintable(engine.error()));
        QVERIFY(mixed.listen(QHostAddress::LocalHost, port));
        for (int i = 0; i < 2; ++i) {
            QTRY_VERIFY(fakeProxy.hasPendingConnections());
            auto peer = fakeProxy.nextPendingConnection();
            QTRY_VERIFY(peer->bytesAvailable() > 0);
            QVERIFY(peer->readAll().startsWith("CONNECT "));
            peer->disconnectFromHost();
        }
        QTRY_VERIFY_WITH_TIMEOUT(offline->calls == 1 && second->calls == 1, 10000);
        QVERIFY(!offline->error.isEmpty());
        QVERIFY(!engine.running());
        mixed.close();

        auto connected = call(bridge, "start", start);
        QVERIFY2(connected.error.isEmpty(), qPrintable(connected.error));
        QVERIFY(connected.value["running"].toBool());
        QCOMPARE(connected.value["startedAt"], call(bridge, "status").value["startedAt"]);
        QCOMPARE(profiles.mixedPort(), port);
        QVERIFY(profiles.runtimeActive());
        QVERIFY(!call(bridge, "testProxy", local).error.isEmpty());
        QVERIFY(call(bridge, "setMode", {{"mode", "global"}}).error.isEmpty());
        QCOMPARE(call(bridge, "status").value["mode"].toString(), "global");
        QCOMPARE(call(bridge, "currentNode").value.toObject(), QJsonObject({{"name", "LOCAL"}}));
        QVERIFY(call(bridge, "setMode", {{"mode", "direct"}}).error.isEmpty());
        QCOMPARE(call(bridge, "currentNode").value["name"].toString(), "DIRECT");
        QVERIFY(call(bridge, "setMode", {{"mode", "rule"}}).error.isEmpty());
        QVERIFY(call(bridge, "selectProxy", {{"group", "ROUTE"}, {"name", "REJECT"}}).error.isEmpty());
        QCOMPARE(selected(bridge), "REJECT");
        QCOMPARE(call(bridge, "currentNode").value.toObject(), QJsonObject({{"name", "REJECT"}}));
        QVERIFY(call(bridge, "selectProxy", {{"group", "ROUTE"}, {"name", "DIRECT"}}).error.isEmpty());
        QCOMPARE(selected(bridge), "DIRECT");
        QCOMPARE(call(bridge, "currentNode").value.toObject(), QJsonObject({{"name", "DIRECT"}}));
        QVERIFY(!call(bridge, "rules").value["rules"].toArray().isEmpty());
        const auto entries = call(bridge, "logs").value.toArray();
        QVERIFY(!entries.isEmpty());
        QVERIFY(entries.last()["time"].toInteger() > 0);

        QTcpSocket tunnel;
        tunnel.setProxy(QNetworkProxy::NoProxy);
        tunnel.connectToHost(QHostAddress::LocalHost, port);
        QTRY_COMPARE(tunnel.state(), QAbstractSocket::ConnectedState);
        const auto dest = "127.0.0.1:" + QByteArray::number(origin.serverPort());
        tunnel.write("CONNECT " + dest + " HTTP/1.1\r\nHost: " + dest + "\r\n\r\n");
        QTRY_VERIFY(tunnel.canReadLine());
        QVERIFY(tunnel.readAll().contains(" 200 "));
        QTRY_VERIFY(origin.hasPendingConnections());
        auto server = origin.nextPendingConnection();
        const QByteArray probe(65536, 'a');
        tunnel.write(probe);
        QTRY_COMPARE(server->bytesAvailable(), probe.size());
        QCOMPARE(server->readAll(), probe);
        server->write(probe);
        QTRY_COMPARE(tunnel.bytesAvailable(), probe.size());
        QCOMPARE(tunnel.readAll(), probe);
        auto stats = call(bridge, "connections").value;
        QVERIFY(!stats["connections"].toArray().isEmpty());
        QVERIFY(stats["uploadTotal"].toDouble() >= probe.size());
        QVERIFY(stats["downloadTotal"].toDouble() >= probe.size());
        const auto summary = call(bridge, "connections", {{"totalsOnly", true}});
        QVERIFY2(summary.error.isEmpty(), qPrintable(summary.error));
        QCOMPARE(summary.calls, 1);
        QVERIFY(summary.value["connections"].isNull());
        QVERIFY(summary.value["uploadTotal"].toDouble() >= probe.size());
        QVERIFY(summary.value["downloadTotal"].toDouble() >= probe.size());
        QVERIFY(QJsonDocument(summary.value.toObject()).toJson(QJsonDocument::Compact).size() < 128);
        const auto id = stats["connections"][0]["id"].toString();
        QVERIFY(!id.isEmpty());
        QVERIFY(call(bridge, "closeConnection", {{"id", id}}).error.isEmpty());
        QTRY_COMPARE(tunnel.state(), QAbstractSocket::UnconnectedState);

        // Exercise the SOCKS5 listener on the same port without relying on any
        // client proxy settings or external DNS service.
        QTcpSocket socks;
        socks.setProxy(QNetworkProxy::NoProxy);
        socks.connectToHost(QHostAddress::LocalHost, port);
        QTRY_COMPARE(socks.state(), QAbstractSocket::ConnectedState);
        socks.write(QByteArray::fromHex("050100"));
        QTRY_COMPARE(socks.bytesAvailable(), 2);
        QCOMPARE(socks.readAll(), QByteArray::fromHex("0500"));
        auto connectRequest = QByteArray::fromHex("050100017f000001");
        connectRequest.append(char(origin.serverPort() >> 8));
        connectRequest.append(char(origin.serverPort() & 0xff));
        socks.write(connectRequest);
        QTRY_VERIFY(socks.bytesAvailable() >= 10);
        QVERIFY(socks.readAll().startsWith(QByteArray::fromHex("0500")));
        QTRY_VERIFY(origin.hasPendingConnections());
        auto target = origin.nextPendingConnection();
        socks.write(probe);
        QTRY_COMPARE(target->bytesAvailable(), probe.size());
        QCOMPARE(target->readAll(), probe);
        auto measuring = send(bridge, "testProxy", {{"name", "LOCAL"}});
        QTRY_VERIFY(fakeProxy.hasPendingConnections());
        QVERIFY(call(bridge, "closeConnection").error.isEmpty());
        QTRY_COMPARE(socks.state(), QAbstractSocket::UnconnectedState);
        QVERIFY(call(bridge, "stop").error.isEmpty());
        QCOMPARE(measuring->calls, 1);
        QVERIFY(!measuring->error.isEmpty());
        QVERIFY(!engine.running());
        QVERIFY(!profiles.runtimeActive());
        QCOMPARE(profiles.mixedPort(), 0);
        QVERIFY(call(bridge, "connections").value["connections"].toArray().isEmpty());
        QVERIFY(mixed.listen(QHostAddress::LocalHost, port));
        mixed.close();

        QVERIFY(call(bridge, "start", start).error.isEmpty());
        QCOMPARE(selected(bridge), "DIRECT");
        QVERIFY(call(bridge, "stop").error.isEmpty());
        auto cancelled = send(bridge, "start", start);
        QVERIFY(call(bridge, "stop").error.isEmpty());
        QTRY_VERIFY(!profiles.runtimeActive());
        QCOMPARE(cancelled->calls, 1);
        QVERIFY(!cancelled->error.isEmpty());
        QThreadPool::globalInstance()->waitForDone();
        QCoreApplication::processEvents();
        QVERIFY(!engine.running() && !engine.busy());
        QVERIFY(mixed.listen(QHostAddress::LocalHost, port));
    }

    void compactDashboard()
    {
        Profiles profiles;
        Engine engine(&profiles);
        EngineBridge bridge(&engine, &profiles);
        QTcpServer freePort;
        freePort.setProxy(QNetworkProxy::NoProxy);
        QVERIFY(freePort.listen(QHostAddress::LocalHost, 0));
        const auto port = freePort.serverPort();
        freePort.close();
        QString profile = "proxies:\n";
        for (int i = 0; i < 1500; ++i) {
            profile += QString("  - {name: Node-%1, type: socks5, server: 127.0.0.1, port: 1080}\n").arg(i);
        }
        profile += "proxy-groups:\n"
                   "  - {name: Inner, type: select, include-all-proxies: true}\n"
                   "  - {name: Outer, type: select, proxies: [Inner]}\n"
                   "rules: [\"MATCH,Outer\"]\n";
        const QString id = QUuid::createUuid().toString(QUuid::WithoutBraces);
        const QJsonObject args{{"profileId", id}, {"config", profile}, {"mode", "rule"},
                               {"mixedPort", port}, {"systemProxy", false}, {"tun", false}};
        auto connected = call(bridge, "start", args);
        QVERIFY2(connected.error.isEmpty(), qPrintable(connected.error));
        QVERIFY(call(bridge, "selectProxy", {{"group", "Inner"}, {"name", "Node-1499"}}).error.isEmpty());
        const auto compact = call(bridge, "currentNode").value.toObject();
        QCOMPARE(compact, QJsonObject({{"name", "Node-1499"}}));
        const auto full = call(bridge, "proxies").value.toObject();
        const auto fullBytes = QJsonDocument(full).toJson(QJsonDocument::Compact).size();
        const auto compactBytes = QJsonDocument(compact).toJson(QJsonDocument::Compact).size();
        qInfo() << "1,500-node payload bytes, catalog and dashboard:" << fullBytes << compactBytes;
        QVERIFY(fullBytes > 1000 * compactBytes);
        QVERIFY(call(bridge, "stop").error.isEmpty());
        QVERIFY(call(bridge, "currentNode").value.toObject().isEmpty());
    }

    void cleanupTestCase()
    {
        if (!home.isEmpty() && home.endsWith('/' + QCoreApplication::applicationName()))
            QDir(home).removeRecursively();
    }
};

QTEST_GUILESS_MAIN(NetworkTest)
#include "network.moc"
