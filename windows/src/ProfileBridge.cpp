#include "ProfileBridge.h"
#include "Engine.h"
#include "Profiles.h"

#include <QCoreApplication>
#include <QFile>
#include <QHostAddress>
#include <QMutex>
#include <QNetworkProxy>
#include <QNetworkReply>
#include <QProcess>
#include <QRegularExpression>
#include <QScopeGuard>
#include <QStandardPaths>
#include <QTimer>
#include <QUuid>
#include <QtConcurrentRun>

namespace {
using ProfileConfig::maxBytes;
const QString tooLarge = QStringLiteral("配置大小不能超过 4 MiB。");

QString subscriptionName(QNetworkReply *response, const QString &fallback) {
    auto title = response->rawHeader("Profile-Title").trimmed();
    if (title.left(7).toLower() == "base64:") {
        auto token = title.mid(7).trimmed().replace('-', '+').replace('_', '/');
        title = QByteArray::fromBase64(token, QByteArray::AbortOnBase64DecodingErrors);
    }
    if (title.isEmpty() || !title.isValidUtf8()) {
        static const QRegularExpression filename(R"re(filename\s*=\s*"?([^";/\\]+))re",
            QRegularExpression::CaseInsensitiveOption);
        title = filename.match(QString::fromUtf8(response->rawHeader("Content-Disposition"))).captured(1).toUtf8();
    }
    const auto name = QString::fromUtf8(title).simplified();
    return name.isEmpty() ? fallback : name.left(96);
}

bool validUrl(const QUrl &url) {
    return url.isValid() && url.scheme() == "https" && !url.host().isEmpty() && url.port() != 0;
}

// Validate the same restricted YAML the core will actually receive. Do not
// echo Mihomo's diagnostics here: they can include subscription credentials.
QString validate(const QByteArray &yaml) {
    // One reusable validation cache, independent of all per-profile runtimes.
    // An invalid import must not allocate a fresh copy of the geodata.
    const QString home = QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation) + "/validation";
    QString error;
    {
        static QMutex lock;
        QMutexLocker guard(&lock);
        if (!Engine::prepareHome(home, &error)) return error;
    }
    const QString path = home + "/check-" + QUuid::createUuid().toString(QUuid::WithoutBraces) + ".yaml";
    const auto cleanup = qScopeGuard([path] { QFile::remove(path); });
    if (!ProfileConfig::writeRuntime(yaml, path, 7897, 9090, QUuid::createUuid().toString(QUuid::WithoutBraces), "rule", false, &error))
        return error;

    QProcess core;
    core.setWorkingDirectory(home);
    core.setStandardOutputFile(QProcess::nullDevice());
    core.setStandardErrorFile(QProcess::nullDevice());
    core.start(QCoreApplication::applicationDirPath() + "/mihomo.exe", {"-t", "-d", home, "-f", path});
    if (!core.waitForStarted(4000)) return "无法启动 Mihomo 校验配置，请检查程序文件。";
    if (!core.waitForFinished(15000)) {
        core.kill();
        core.waitForFinished(2000);
        return "Mihomo 校验超时，原配置已保留。";
    }
    if (core.exitStatus() != QProcess::NormalExit || core.exitCode() != 0)
        return "Mihomo 校验失败，请检查节点、策略组和规则。";
    return {};
}
} // namespace


ProfileBridge::ProfileBridge(Profiles *profiles, QObject *parent)
    : QObject(parent), profiles(profiles) {}

bool ProfileBridge::dispatch(const QString &action, const QJsonObject &args, Reply reply) {
    QString error;
    if (action == "loadData") {
        const auto data = profiles->loadData(&error);
        reply(data, error);
    } else if (action == "saveData") {
        profiles->saveData(args["data"].toObject(), &error);
        reply(QJsonValue::Null, error);
    } else if (action == "fetchProfile") {
        const QUrl url(args["url"].toString(), QUrl::StrictMode);
        if (!validUrl(url)) {
            reply({}, "请输入有效的 HTTPS 订阅链接。");
        } else if (!args["ageSecretKey"].toString().isEmpty()) {
            reply({}, "Windows 版暂不支持 AGE 加密订阅。");
        } else {
            auto *network = new QNetworkAccessManager(this);
            auto done = [network, reply = std::move(reply)](QJsonValue value, QString error) {
                network->deleteLater();
                reply(value, error);
            };
            fetch(url, network, {{"name", url.host()}}, done, QDeadlineTimer(20000), 7);
        }
    } else if (action == "normalizeProfile" || action == "previewProfile") {
        auto data = args["content"].toString().toUtf8();
        if (args["encoding"] == "base64") {
            if (data.size() > (maxBytes + 2) / 3 * 4) {
                reply({}, tooLarge);
                return true;
            }
            data = QByteArray::fromBase64(data, QByteArray::AbortOnBase64DecodingErrors);
        }
        if (!args["ageSecretKey"].toString().isEmpty() || data.startsWith("age-encryption.org/") ||
            data.startsWith("-----BEGIN AGE ENCRYPTED FILE-----")) {
            reply({}, "Windows 版暂不支持 AGE 加密订阅。");
        } else if (action == "previewProfile" && !args["overrides"].isObject()) {
            reply({}, "配置覆写格式无效。");
        } else {
            const auto overrides = action == "previewProfile" ? args["overrides"].toObject() : QJsonObject{};
            normalize(data, {}, overrides, std::move(reply));
        }
    } else {
        return false;
    }
    return true;
}

void ProfileBridge::normalize(const QByteArray &data, const QJsonObject &meta,
                              const QJsonObject &overrides, Reply reply) {
    if (data.size() > maxBytes) return reply({}, tooLarge);
    auto run = [data, downloaded = !meta.isEmpty(), overrides] {
        auto result = ProfileConfig::parse(data, downloaded, overrides);
        if (result.error.isEmpty()) result.error = validate(result.yaml);
        return result;
    };
    QtConcurrent::run(run).then(this, [reply = std::move(reply), meta](ProfileConfig::Result result) {
        if (!result.error.isEmpty()) return reply({}, result.error);
        auto value = meta;
        value["content"] = QString::fromUtf8(result.yaml);
        reply(value, {});
    });
}

void ProfileBridge::fetch(const QUrl &url, QNetworkAccessManager *network, QJsonObject meta,
                          Reply reply, QDeadlineTimer deadline, int redirects) {
    if (!validUrl(url) || redirects < 0) return reply({}, "订阅地址或重定向不安全。");
    if (deadline.hasExpired()) return reply({}, "订阅下载超时，请稍后再试。");
    // Follow an active mixed proxy, never a stale system proxy. Isolate each
    // subscription's redirect chain, cookies and saved HTTP credentials.
    const auto port = profiles->mixedPort();
    const bool local = url.host() == "localhost" || QHostAddress(url.host()).isLoopback();
    network->setProxy(port && !local ? QNetworkProxy(QNetworkProxy::HttpProxy, "127.0.0.1", quint16(port)) :
                                      QNetworkProxy(QNetworkProxy::NoProxy));
    QNetworkRequest request(url.adjusted(QUrl::RemoveUserInfo | QUrl::RemoveFragment));
    request.setRawHeader("User-Agent", "mihomo/1.19.35");
    request.setRawHeader("Accept", "application/yaml, text/yaml, text/plain, application/json, */*");
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    request.setAttribute(QNetworkRequest::CookieLoadControlAttribute, QNetworkRequest::Manual);
    request.setAttribute(QNetworkRequest::CookieSaveControlAttribute, QNetworkRequest::Manual);
    request.setAttribute(QNetworkRequest::AuthenticationReuseAttribute, QNetworkRequest::Manual);
    if (!url.userInfo().isEmpty()) {
        const auto basic = url.userName(QUrl::FullyDecoded) + ":" + url.password(QUrl::FullyDecoded);
        request.setRawHeader("Authorization", "Basic " + basic.toUtf8().toBase64());
    }

    auto *response = network->get(request);
    response->setReadBufferSize(maxBytes + 1);
    QTimer::singleShot(int(deadline.remainingTime()), response, [response] { response->abort(); });
    auto bytes = std::make_shared<QByteArray>();
    connect(response, &QIODevice::readyRead, this, [response, bytes] {
        bytes->append(response->read(maxBytes + 1 - bytes->size()));
        if (bytes->size() > maxBytes) response->abort();
    });
    connect(response, &QNetworkReply::finished, this, [=, this]() mutable {
        response->deleteLater();
        if (deadline.hasExpired()) return reply({}, "订阅下载超时，请稍后再试。");
        if (bytes->size() > maxBytes || response->header(QNetworkRequest::ContentLengthHeader).toLongLong() > maxBytes)
            return reply({}, tooLarge);
        const int status = response->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        const auto redirect = response->attribute(QNetworkRequest::RedirectionTargetAttribute).toUrl();
        auto quota = response->rawHeader("Subscription-Userinfo");
        if (quota.isEmpty()) quota = response->rawHeader("X-Amz-Meta-Subscription-Userinfo");
        if (!quota.isEmpty()) meta["userInfo"] = QString::fromUtf8(quota.left(4096));
        if (!redirect.isEmpty() && status >= 300 && status < 400) {
            auto next = response->url().resolved(redirect);
            if (!next.userInfo().isEmpty()) return reply({}, "订阅重定向地址无效。");
            if (next.host() == url.host() && next.port(443) == url.port(443))
                next.setUserInfo(url.userInfo(QUrl::FullyEncoded), QUrl::StrictMode);
            return fetch(next, network, meta, reply, deadline, redirects - 1);
        }
        if (response->error() != QNetworkReply::NoError || status < 200 || status >= 300 || status == 206)
            return reply({}, status ? QString("订阅下载失败，HTTP %1。").arg(status) :
                                      QString("无法下载订阅，请检查网络和证书。"));
        if (response->bytesAvailable()) bytes->append(response->read(maxBytes + 1 - bytes->size()));
        meta["name"] = subscriptionName(response, meta["name"].toString());
        normalize(*bytes, meta, {}, std::move(reply));
    });
}
