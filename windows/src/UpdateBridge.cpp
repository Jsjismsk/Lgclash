#include "UpdateBridge.h"
#include "Profiles.h"

#include <QCoreApplication>
#include <QCryptographicHash>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QNetworkReply>
#include <QNetworkProxy>
#include <QRegularExpression>
#include <QSaveFile>
#include <QStandardPaths>
#include <QTimer>
#include <QtConcurrentRun>
#include <array>
#include <memory>
#include <qt_windows.h>
#include <shellapi.h>

namespace {
const QString repo = "Jsjismsk/Lgclash";
constexpr qint64 maxPackage = 512LL * 1024 * 1024;
constexpr qint64 maxMetadata = 8LL * 1024 * 1024;
const QString versionPattern = R"((0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})(?:-preview\.([1-9]\d{0,7}))?)";

std::array<int, 4> versionKey(const QString &text) {
    static const QRegularExpression pattern("\\A" + versionPattern + "\\z");
    const auto m = pattern.match(text);
    if (!m.hasMatch()) return {-1, 0, 0, 0};
    // A final release follows every preview with the same three components.
    return {m.captured(1).toInt(), m.captured(2).toInt(), m.captured(3).toInt(),
            m.captured(4).isEmpty() ? INT_MAX : m.captured(4).toInt()};
}

QNetworkRequest requestFor(const QUrl &url) {
    QNetworkRequest request(url);
    request.setRawHeader("User-Agent", "Lgclash-Windows/" + QCoreApplication::applicationVersion().toLatin1());
    request.setAttribute(QNetworkRequest::CookieLoadControlAttribute, QNetworkRequest::Manual);
    request.setAttribute(QNetworkRequest::CookieSaveControlAttribute, QNetworkRequest::Manual);
    request.setAttribute(QNetworkRequest::AuthenticationReuseAttribute, QNetworkRequest::Manual);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    request.setTransferTimeout(20000);
    return request;
}
}

UpdateBridge::UpdateBridge(const Profiles *profiles, QObject *parent) : QObject(parent), profiles(profiles) {}

QString UpdateBridge::folder() {
    return QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation) + "/updates";
}

bool UpdateBridge::newer(const QString &version, const QString &current) {
    const auto currentKey = versionKey(current);
    return currentKey[0] >= 0 && versionKey(version) > currentKey;
}

UpdateBridge::Release UpdateBridge::newest(const QJsonArray &releases) {
    static const QRegularExpression filename("\\ALgclash-Windows-x64-v(" + versionPattern + ")\\.zip\\z");
    static const QRegularExpression safeTag(R"(\A[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}\z)");
    static const QRegularExpression digest(R"(\Asha256:([a-fA-F0-9]{64})\z)");
    Release best;
    for (const QJsonValue release : releases) {
        if (release["draft"].toBool()) continue;
        const auto tag = release["tag_name"].toString();
        if (!safeTag.match(tag).hasMatch()) continue;
        for (const QJsonValue item : release["assets"].toArray()) {
            const QString name = item["name"].toString();
            const auto match = filename.match(name);
            if (!match.hasMatch() || item["state"].toString() != "uploaded") continue;
            const QString version = match.captured(1);
            const auto url = "https://github.com/" + repo + "/releases/download/" + tag + "/" + name;
            if (tag != "v" + version || item["browser_download_url"].toString() != url) continue;
            const auto size = item["size"].toInteger();
            if (size <= 0 || size > maxPackage) continue;
            const auto hash = QByteArray::fromHex(digest.match(item["digest"].toString()).captured(1).toLatin1());
            if (best.version.isEmpty() || newer(version, best.version) ||
                (version == best.version && best.sha256.isEmpty() && !hash.isEmpty()))
                best = {version, name, QUrl(url), hash, size};
        }
    }
    return best;
}

bool UpdateBridge::trustedRedirect(const QUrl &url) {
    return url.isValid() && url.scheme() == "https" && url.port(443) == 443 && url.userInfo().isEmpty() &&
           (url.host() == "release-assets.githubusercontent.com" || url.host() == "objects.githubusercontent.com");
}

bool UpdateBridge::verified(const Release &asset, const QString &path) {
    QFile file(path);
    QCryptographicHash hash(QCryptographicHash::Sha256);
    return asset.sha256.size() == 32 && !QFileInfo(path).isSymLink() && file.open(QIODevice::ReadOnly) &&
           file.size() == asset.size && hash.addData(&file) && hash.result() == asset.sha256;
}

QJsonObject UpdateBridge::status() const {
    const auto current = QCoreApplication::applicationVersion();
    return {{"currentVersion", current}, {"latestVersion", selected.version},
            {"published", !selected.version.isEmpty()}, {"available", newer(selected.version, current)},
            {"canDownload", selected.sha256.size() == 32}, {"ready", selected.ready}, {"assetSize", selected.size}};
}

bool UpdateBridge::dispatch(const QString &action, const QJsonObject &args, Reply reply) {
    if (action != "checkUpdate" && action != "downloadUpdate" && action != "openUpdate") return false;
    if (busy) {
        reply({}, "更新请求正在进行，请稍候。");
        return true;
    }
    // Check and download may occur in different sessions. Only the native
    // engine supplies a live mixed port, never the renderer's saved settings.
    const auto port = profiles ? profiles->mixedPort() : 0;
    const auto proxy = port ? QNetworkProxy(QNetworkProxy::HttpProxy, "127.0.0.1", quint16(port))
                            : QNetworkProxy();
    if (network.proxy() != proxy) {
        network.clearConnectionCache();
        network.setProxy(proxy);
    }
    busy = true;
    const auto done = [this, reply = std::move(reply)](QJsonValue value, QString error) {
        busy = false;
        reply(value, error);
    };
    if (action == "checkUpdate") {
        check(done);
    } else if (args["version"].toString() != selected.version || !status()["available"].toBool() ||
               selected.sha256.size() != 32) {
        done({}, "请重新检查 Windows 更新，确认版本和校验信息。");
    } else if (action == "downloadUpdate") {
        download(done);
    } else {
        inspectFile(true, done);
    }
    return true;
}

void UpdateBridge::check(Reply reply) {
    // /latest omits previews and may point to an Android/macOS-only release.
    auto request = requestFor(QUrl("https://api.github.com/repos/" + repo + "/releases?per_page=100"));
    request.setRawHeader("Accept", "application/vnd.github+json");
    auto *response = network.get(request);
    response->setReadBufferSize(maxMetadata + 1);
    QTimer::singleShot(30000, response, [response] { response->abort(); });
    connect(response, &QNetworkReply::readyRead, this, [response] {
        if (response->bytesAvailable() > maxMetadata) response->abort();
    });
    connect(response, &QNetworkReply::finished, this, [this, response, reply] {
        response->deleteLater();
        auto code = response->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        if (code == 403 || code == 429) return reply({}, "GitHub 暂时限制了更新请求，请稍后重试。");
        if (code != 200 || response->error() != QNetworkReply::NoError)
            return reply({}, "无法连接 GitHub 检查更新，请检查网络后重试。");
        const auto document = QJsonDocument::fromJson(response->readAll());
        if (!document.isArray()) return reply({}, "GitHub 返回的版本信息无效。");
        selected = newest(document.array());
        if (status()["available"].toBool() && QFileInfo::exists(folder() + "/" + selected.name))
            return inspectFile(false, reply);
        reply(status(), {});
    });
}

void UpdateBridge::download(Reply reply) {
    if (!QDir().mkpath(folder()) || QFileInfo(folder()).isJunction() || QFileInfo(folder()).isSymLink())
        return reply({}, "无法创建更新目录。");
    auto file = std::make_shared<QSaveFile>(folder() + "/" + selected.name);
    if (!file->open(QIODevice::WriteOnly)) return reply({}, "无法保存更新包，请检查用户目录。");
    selected.ready = false;
    auto request = requestFor(selected.url);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::UserVerifiedRedirectPolicy);
    request.setMaximumRedirectsAllowed(3);
    request.setRawHeader("Accept-Encoding", "identity");
    auto *response = network.get(request);
    response->setReadBufferSize(512 * 1024);
    auto hash = std::make_shared<QCryptographicHash>(QCryptographicHash::Sha256);
    QTimer::singleShot(300000, response, [response] { response->abort(); });
    connect(response, &QNetworkReply::redirected, this, [response](const QUrl &target) {
        if (trustedRedirect(target)) response->redirectAllowed();
        else response->abort();
    });
    auto consume = [response, file, hash, size = selected.size] {
        if (response->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 200) return true;
        while (response->bytesAvailable() > 0) {
            const auto chunk = response->read(128 * 1024);
            if (chunk.isEmpty() || file->pos() + chunk.size() > size || file->write(chunk) != chunk.size()) return false;
            hash->addData(chunk);
        }
        return true;
    };
    connect(response, &QNetworkReply::readyRead, this, [response, consume] {
        if (!consume()) response->abort();
    });
    connect(response, &QNetworkReply::finished, this, [this, response, file, hash, consume, reply] {
        response->deleteLater();
        if (response->error() != QNetworkReply::NoError ||
            response->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 200 || !consume())
            return reply({}, "更新包下载失败，请检查网络和磁盘空间后重试。");
        if (file->pos() != selected.size || hash->result() != selected.sha256)
            return reply({}, "更新包大小或 SHA-256 校验失败，已取消保存。");
        if (!file->commit()) return reply({}, "无法保存已下载的更新包。");
        selected.ready = true;
        reply(status(), {});
    });
}

void UpdateBridge::inspectFile(bool openFolder, Reply reply) {
    const auto path = folder() + "/" + selected.name;
    QtConcurrent::run(verified, selected, path).then(this, [this, openFolder, reply](bool ok) {
        selected.ready = ok;
        if (!openFolder) return reply(status(), {});
        if (!ok) return reply({}, "更新包缺失或校验失败，请重新下载。");
        // Hand Explorer a fixed local directory, never a downloaded file or renderer-supplied path.
        const auto directory = QDir::toNativeSeparators(folder());
        if (!QFileInfo(directory).isDir() || QFileInfo(directory).isJunction() || QFileInfo(directory).isSymLink() ||
            reinterpret_cast<INT_PTR>(ShellExecuteW(nullptr, L"open", directory.toStdWString().c_str(),
                                                    nullptr, nullptr, SW_SHOWNORMAL)) <= 32)
            return reply({}, "无法打开更新目录。");
        reply(QJsonObject{{"launched", true}}, {});
    });
}
