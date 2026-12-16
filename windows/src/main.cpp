#include "Engine.h"
#include "Profiles.h"
#include "Shell.h"

#include <QApplication>
#include <QCryptographicHash>
#include <QDir>
#include <QLocalServer>
#include <QLocalSocket>
#include <QLockFile>
#include <QMessageBox>
#include <QScreen>
#include <QSettings>
#include <QJsonArray>
#include <QStandardPaths>
#include <QTcpServer>
#include <QThreadPool>
#include <QUuid>
#include <qt_windows.h>
#include <thread>

static int run(int argc, char **argv) {
    QApplication app(argc, argv);
    app.setQuitOnLastWindowClosed(false);
    QApplication::setOrganizationName("Lgclash");
    QApplication::setApplicationName("Windows");
    QApplication::setApplicationVersion(APP_VERSION);
    QApplication::setApplicationDisplayName("Lgclash");
    QApplication::setWindowIcon(QIcon(":/icon.webp"));
    const bool smoke = app.arguments().contains("--ui-smoke");
    if (smoke) {
        QStandardPaths::setTestModeEnabled(true);
        QApplication::setApplicationName("UITest-" + QUuid::createUuid().toString(QUuid::WithoutBraces));
        QSettings::setDefaultFormat(QSettings::IniFormat);
        QSettings::setPath(QSettings::IniFormat, QSettings::UserScope, QDir::tempPath() + "/LgclashSmoke");
        const auto artifacts = "smoke-" + QApplication::applicationName();
        if (!QDir().mkdir(artifacts) || !QDir::setCurrent(artifacts)) return 4;
    }
    const auto data = QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation);
    QDir().mkpath(data);
    const auto pipe = "Lgclash-" + QCryptographicHash::hash(data.toUtf8(), QCryptographicHash::Sha256).toHex().left(20);
    QLockFile lock(data + "/instance.lock");
    lock.setStaleLockTime(0);
    if (!lock.tryLock(150)) {
        QLocalSocket peer;
        peer.connectToServer(pipe);
        if (peer.waitForConnected(800)) return 0;
        QMessageBox::warning(nullptr, "Lgclash", "无法打开程序。请检查已有窗口和应用数据目录的写入权限。");
        return 1;
    }
    QLocalServer server;
    server.setSocketOptions(QLocalServer::UserAccessOption);
    server.listen(pipe);
    int code;
    {
        Profiles profiles;
        if (smoke && app.arguments().contains("--graphics-test")) {
            const bool neon = app.arguments().contains("--neon");
            const QJsonObject preferences{{"graphicsAcceleration", "on"},
                {"background", neon ? "NeonGlyphs" : "SoftAurora"},
                {"appearance", app.arguments().contains("--dark") ? "dark" : "light"}};
            QString error;
            if (!profiles.saveData({{"profiles", QJsonArray{}}, {"activeId", QJsonValue::Null},
                                    {"preferences", preferences}}, &error)) return 6;
        }
        if (smoke && app.arguments().contains("--local-session")) {
            QTcpServer reservation;
            if (!reservation.listen(QHostAddress::LocalHost, 0)) return 5;
            const auto id = QUuid::createUuid().toString(QUuid::WithoutBraces);
            const QJsonObject profile{{"id", id}, {"name", "本机回环测试"},
                {"content", "proxy-groups: [{name: LOCAL, type: select, proxies: [DIRECT, REJECT]}]\n"
                            "rules: [\"MATCH,LOCAL\"]\n"},
                {"updatedAt", QDateTime::currentMSecsSinceEpoch()}};
            const QJsonObject preferences{{"appearance", "dark"}, {"localOnlyConfirmed", true},
                {"mixedPort", reservation.serverPort()}, {"systemProxy", false}, {"tun", false}};
            QString error;
            if (!profiles.saveData({{"profiles", QJsonArray{profile}}, {"activeId", id},
                                    {"preferences", preferences}}, &error)) return 6;
        }
        Engine engine(&profiles);
        Shell window(&profiles, &engine, smoke);
        if (smoke) window.setAttribute(Qt::WA_ShowWithoutActivating);
        QObject::connect(&server, &QLocalServer::newConnection, &app, [&] {
            while (auto peer = server.nextPendingConnection()) peer->deleteLater();
            window.restore();
        });
        window.resize(QSize(1210, 860).boundedTo(app.primaryScreen()->availableSize() - QSize(36, 58)));
        window.show();
        window.start();
        code = app.exec();
        QThreadPool::globalInstance()->waitForDone();
    }
    return code;
}

static int runUi(int argc, char **argv) {
    // WebView2's input context and Qt's platform plugin share the UI-thread
    // apartment. Let both unwind before releasing the last COM reference.
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 2;
    const int result = run(argc, argv);
    CoUninitialize();
    return result;
}

int main(int argc, char **argv) {
    // Keep the UI STA lifetime strictly within the process lifetime. Text
    // services can finish thread detach while their DLLs are still loaded.
    int code = 1;
    std::thread ui([&] { code = runUi(argc, argv); });
    ui.join();
    return code;
}
