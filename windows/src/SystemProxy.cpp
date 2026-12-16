#include "SystemProxy.h"

#include <QSettings>
#include <QVariantMap>
#include <qt_windows.h>
#include <wininet.h>

namespace {
constexpr auto leaseKey = "runtime/proxyLease";

struct Settings {
    DWORD flags = 0;
    QString server;
    QString bypass;

    bool operator==(const Settings &) const = default;
};

bool read(Settings &settings)
{
    INTERNET_PER_CONN_OPTIONW options[3]{};
    // Preserve the user's automatic detection preference even when WinINet
    // temporarily suppresses it for the current network.
    options[0].dwOption = INTERNET_PER_CONN_FLAGS_UI;
    options[1].dwOption = INTERNET_PER_CONN_PROXY_SERVER;
    options[2].dwOption = INTERNET_PER_CONN_PROXY_BYPASS;
    INTERNET_PER_CONN_OPTION_LISTW list{};
    list.dwSize = sizeof(list);
    list.dwOptionCount = 3;
    list.pOptions = options;
    DWORD length = sizeof(list);
    if (!InternetQueryOptionW(nullptr, INTERNET_OPTION_PER_CONNECTION_OPTION, &list, &length))
        return false;
    settings.flags = options[0].Value.dwValue;
    settings.server = QString::fromWCharArray(options[1].Value.pszValue);
    settings.bypass = QString::fromWCharArray(options[2].Value.pszValue);
    GlobalFree(options[1].Value.pszValue);
    GlobalFree(options[2].Value.pszValue);
    return true;
}

bool write(const Settings &settings)
{
    auto server = settings.server.toStdWString();
    auto bypass = settings.bypass.toStdWString();
    INTERNET_PER_CONN_OPTIONW options[3]{};
    options[0].dwOption = INTERNET_PER_CONN_FLAGS;
    options[0].Value.dwValue = settings.flags;
    options[1].dwOption = INTERNET_PER_CONN_PROXY_SERVER;
    options[1].Value.pszValue = server.data();
    options[2].dwOption = INTERNET_PER_CONN_PROXY_BYPASS;
    options[2].Value.pszValue = bypass.data();
    INTERNET_PER_CONN_OPTION_LISTW list{};
    list.dwSize = sizeof(list);
    list.dwOptionCount = 3;
    list.pOptions = options;
    if (!InternetSetOptionW(nullptr, INTERNET_OPTION_PER_CONNECTION_OPTION, &list, sizeof(list)))
        return false;
    InternetSetOptionW(nullptr, INTERNET_OPTION_SETTINGS_CHANGED, nullptr, 0);
    InternetSetOptionW(nullptr, INTERNET_OPTION_REFRESH, nullptr, 0);
    return true;
}

Settings localProxy(int port)
{
    return {PROXY_TYPE_DIRECT | PROXY_TYPE_PROXY,
            QStringLiteral("127.0.0.1:%1").arg(port),
            QStringLiteral("localhost;127.*;[::1];<local>")};
}
}

QString SystemProxy::restore()
{
    QSettings store;
    const auto lease = store.value(leaseKey).toMap();
    if (lease.isEmpty())
        return {};
    Settings current;
    if (!read(current))
        return QStringLiteral("无法读取系统代理，请在 Windows 网络设置中检查代理。");
    // A manual edit or another proxy client takes precedence over our snapshot.
    if (current == localProxy(lease.value("port").toInt())) {
        Settings prior{lease.value("flags").toUInt(), lease.value("server").toString(),
                       lease.value("bypass").toString()};
        if (!write(prior))
            return QStringLiteral("系统代理恢复失败。请检查 Windows 网络设置，重启应用将再次尝试。");
    }
    store.remove(leaseKey);
    store.sync();
    return {};
}

QString SystemProxy::enable(int port)
{
    if (const auto error = restore(); !error.isEmpty())
        return error;
    Settings prior;
    if (!read(prior))
        return QStringLiteral("无法读取 Windows 系统代理。");
    // Persist before writing, so even a crash can be recovered on the next launch.
    QSettings store;
    store.setValue(leaseKey, QVariantMap{{"port", port}, {"flags", uint(prior.flags)},
                                         {"server", prior.server}, {"bypass", prior.bypass}});
    store.sync();
    if (store.status() != QSettings::NoError)
        return QStringLiteral("无法备份系统代理，已取消连接。");
    const auto requested = localProxy(port);
    Settings actual;
    if (!write(requested) || !read(actual) || actual != requested) {
        if (const auto error = restore(); !error.isEmpty())
            return error;
        return QStringLiteral("Windows 未能启用系统代理，请检查代理设置权限。");
    }
    return {};
}
