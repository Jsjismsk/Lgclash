#include "ProfileConfig.h"

#include <QCryptographicHash>
#include <QJsonDocument>
#include <QJsonObject>
#include <QRegularExpression>
#include <QSaveFile>
#include <QSet>
#include <QUrlQuery>
#include <yaml-cpp/yaml.h>

namespace {
using YAML::Node;
using namespace ProfileConfig;

const QString badFormat = QStringLiteral("未识别到可用的 Clash 配置或节点列表。");
const QString tooLarge = QStringLiteral("配置内容或展开后的数据过大。");
const QString invalidNode = QStringLiteral("节点信息不完整或分享链接格式不受支持。");

QString str(const Node &node) {
    return node && node.IsScalar() ? QString::fromStdString(node.Scalar()) : QString();
}

QByteArray base64(QByteArray value) {
    value.replace('-', '+').replace('_', '/');
    return QByteArray::fromBase64(value, QByteArray::AbortOnBase64DecodingErrors);
}

// Expand YAML merges before applying any restrictions. Limit both the depth and
// the total expanded content so aliases cannot multiply a small subscription.
struct Expansion {
    int nodes = 250000;
    qint64 bytes = maxBytes * 2;
    Node copy(const Node &input, int depth = 0) {
        if (depth > 48 || --nodes < 0) throw tooLarge;
        if (input.IsScalar()) {
            if ((bytes -= qint64(input.Scalar().size())) < 0) throw tooLarge;
            Node value(input.Scalar());
            value.SetTag(input.Tag());
            return value;
        }
        Node out(input.Type());
        if (input.IsSequence()) {
            for (auto element : input) out.push_back(copy(element, depth + 1));
        } else if (input.IsMap()) {
            QSet<QString> keys;
            QList<Node> inherited;
            for (const auto &pair : input) {
                QString key = str(pair.first);
                if (key.isEmpty() || keys.contains(key)) throw badFormat;
                if ((bytes -= qint64(pair.first.Scalar().size())) < 0) throw tooLarge;
                keys.insert(key);
                Node value = copy(pair.second, depth + 1);
                if (key != "<<") {
                    out.force_insert(key.toStdString(), value);
                } else if (value.IsSequence()) {
                    for (auto item : value) inherited.append(item);
                } else {
                    inherited.append(value);
                }
            }
            for (const auto &map : inherited) {
                if (!map.IsMap()) throw badFormat;
                for (const auto &pair : map) {
                    QString key = str(pair.first);
                    if (!keys.contains(key)) out.force_insert(pair.first, pair.second);
                    keys.insert(key);
                }
            }
        }
        return out;
    }
};

// yaml-cpp's default emitter can turn quoted numeric credentials into numbers.
// Keep explicit strings and REALITY short IDs as strings for Mihomo's YAML parser.
void writeNode(YAML::Emitter &out, const Node &value, const std::string &key = {}) {
    if (value.IsSequence()) {
        out << YAML::BeginSeq;
        for (const auto &child : value) writeNode(out, child);
        out << YAML::EndSeq;
    } else if (value.IsMap()) {
        out << YAML::BeginMap;
        for (const auto &item : value) {
            out << YAML::Key << item.first.Scalar() << YAML::Value;
            writeNode(out, item.second, item.first.Scalar());
        }
        out << YAML::EndMap;
    } else if (value.IsScalar()) {
        if (value.Tag() == "!" || value.Tag() == "tag:yaml.org,2002:str" ||
            key == "short-id" || key == "password" || key == "username" || key == "name")
            out << YAML::DoubleQuoted;
        out << value.Scalar();
    } else {
        out << YAML::Null;
    }
}

QByteArray encode(const Node &root) {
    YAML::Emitter out;
    writeNode(out, root);
    if (!out.good()) throw badFormat;
    return QByteArray(out.c_str(), qsizetype(out.size())) + '\n';
}

void addIfPresent(Node node, const char *key, const QString &value) {
    if (!value.isEmpty()) node[key] = value.toStdString();
}

void transport(Node node, const QString &protocol, const QString &network,
               const QString &host, const QString &path, const QString &sni) {
    if (!network.isEmpty() && network != "tcp" && network != "raw") {
        node["network"] = network.toStdString();
        if (network == "ws") {
            if (!host.isEmpty()) node["ws-opts"]["headers"]["Host"] = host.toStdString();
            addIfPresent(node["ws-opts"], "path", path);
        } else if (network == "grpc") {
            addIfPresent(node["grpc-opts"], "grpc-service-name", path);
        } else if (network != "http" && network != "h2") {
            throw invalidNode;
        }
    }
    addIfPresent(node, protocol == "vless" || protocol == "vmess" ? "servername" : "sni", sni);
}

Node shareLink(QString line) {
    QString scheme = line.section("://", 0, 0).toLower();
    const QString payload = line.mid(scheme.length() + 3);
    Node node(YAML::NodeType::Map);
    if (scheme == "vmess") {
        const auto info = QJsonDocument::fromJson(base64(payload.section('#', 0, 0).toLatin1())).object();
        auto get = [&info](const QString &key) { return info[key].toVariant().toString(); };
        if (info.isEmpty() || get("id").isEmpty()) throw invalidNode;
        node["type"] = "vmess";
        node["name"] = get("ps").toStdString();
        node["server"] = get("add").toStdString();
        node["port"] = get("port").toInt();
        node["uuid"] = get("id").toStdString();
        node["alterId"] = get("aid").toInt();
        node["cipher"] = get("scy").isEmpty() ? "auto" : get("scy").toStdString();
        node["tls"] = get("tls") == "tls";
        transport(node, scheme, get("net"), get("host"), get("path"), get("sni"));
        return node;
    }

    // Shadowsocks supports both an encoded "cipher:password" user and
    // legacy links that encode the entire authority.
    if (scheme == "ss" && !payload.section('#', 0, 0).contains('@')) {
        QString authority = QString::fromUtf8(base64(payload.section('#', 0, 0).toLatin1()));
        if (!authority.contains('@')) throw invalidNode;
        int at = authority.lastIndexOf('@');
        line = "ss://" + QString::fromLatin1(authority.left(at).toUtf8().toBase64()) +
               authority.mid(at) + "#" + payload.section('#', 1);
    }
    const QUrl url(line);
    if (!url.isValid() || url.host().isEmpty() || url.port() < 1) throw invalidNode;
    const QUrlQuery query(url);
    auto param = [&query](const char *key) { return query.queryItemValue(key, QUrl::FullyDecoded); };
    QString user = url.userName(QUrl::FullyDecoded);
    QString password = url.password(QUrl::FullyDecoded);
    node["name"] = url.fragment(QUrl::FullyDecoded).toStdString();
    node["server"] = url.host().toStdString();
    node["port"] = url.port();
    if (scheme == "http" || scheme == "https" || scheme == "socks" ||
        scheme == "socks5" || scheme == "socks5h") {
        if (scheme.startsWith("http") && (url.hasQuery() || (url.path() != "/" && !url.path().isEmpty())))
            throw invalidNode;
        node["type"] = scheme.startsWith("http") ? "http" : "socks5";
        if (scheme == "https") node["tls"] = true;
        addIfPresent(node, "username", user);
        addIfPresent(node, "password", password);
        return node;
    }
    if (scheme == "ss") {
        if (password.isEmpty()) {
            QString plain = QString::fromUtf8(base64(user.toLatin1()));
            user = plain.section(':', 0, 0);
            password = plain.section(':', 1);
        }
        if (user.isEmpty() || password.isEmpty() || !param("plugin").isEmpty()) throw invalidNode;
        node["type"] = "ss";
        node["cipher"] = user.toStdString();
        node["password"] = password.toStdString();
        return node;
    }
    if (scheme == "hy2") scheme = "hysteria2";
    if (scheme != "trojan" && scheme != "vless" && scheme != "hysteria2" &&
        scheme != "anytls" && scheme != "tuic") throw invalidNode;
    if (user.isEmpty()) throw invalidNode;
    node["type"] = scheme.toStdString();
    if (scheme == "vless" || scheme == "tuic") {
        node["uuid"] = user.toStdString();
        if (scheme == "tuic") {
            node["password"] = password.toStdString();
            addIfPresent(node, "congestion-controller", param("congestion_control"));
        } else {
            node["tls"] = param("security") == "tls" || param("security") == "reality";
            addIfPresent(node, "flow", param("flow"));
            if (param("security") == "reality") {
                node["reality-opts"]["public-key"] = param("pbk").toStdString();
                node["reality-opts"]["short-id"] = param("sid").toStdString();
            }
        }
    } else {
        node["password"] = QUrl::fromPercentEncoding(url.userInfo(QUrl::FullyEncoded).toLatin1()).toStdString();
        if (scheme == "hysteria2") {
            addIfPresent(node, "obfs", param("obfs"));
            addIfPresent(node, "obfs-password", param("obfs-password"));
        }
    }
    addIfPresent(node, "client-fingerprint", param("fp"));
    for (const auto &alpn : param("alpn").split(',', Qt::SkipEmptyParts))
        node["alpn"].push_back(alpn.toStdString());
    transport(node, scheme, param("type"), param("host"),
              param("type") == "grpc" ? param("serviceName") : param("path"), param("sni"));
    return node;
}

Node linksToNodes(const QStringList &lines) {
    Node nodes(YAML::NodeType::Sequence);
    QSet<QString> names{"GLOBAL", "DIRECT", "REJECT", "PASS", "REJECT-DROP"};
    QHash<QString, int> suffixes;
    for (const auto &raw : lines) {
        const auto line = raw.trimmed();
        if (line.isEmpty() || line.startsWith('#')) continue;
        if (!line.contains("://")) throw badFormat;
        Node node = shareLink(line);
        QString base = str(node["name"]).trimmed();
        if (base.isEmpty()) base = str(node["server"]);
        QString name = base;
        while (names.contains(name)) name = base + " (" + QString::number(++suffixes[base] + 1) + ")";
        names.insert(name);
        node["name"] = name.toStdString();
        nodes.push_back(node);
    }
    return nodes;
}

Node document(QByteArray data) {
    if (data.size() > maxBytes) throw tooLarge;
    if (data.startsWith("\xef\xbb\xbf")) data.remove(0, 3);
    if (!data.contains(':')) {
        data = base64(data.simplified().replace(" ", ""));
    }
    if (data.trimmed().isEmpty() || data.trimmed().startsWith('<') ||
        !data.isValidUtf8() || data.contains('\0')) throw badFormat;

    Node root(YAML::NodeType::Map);
    static const QRegularExpression firstLink(R"(\A(?:\s*#[^\n]*\n)*\s*[a-zA-Z0-9+.-]+://)");
    const auto text = QString::fromUtf8(data);
    if (text.contains(firstLink)) {
        root["proxies"] = linksToNodes(text.split('\n'));
        return root;
    }
    const auto docs = YAML::LoadAll(data.toStdString());
    if (docs.size() != 1) throw badFormat;
    const auto decoded = Expansion{}.copy(docs.front());
    if (decoded.IsMap()) return decoded;
    if (!decoded.IsSequence() || !decoded.size()) throw badFormat;
    if (decoded[0].IsScalar()) {
        QStringList lines;
        for (const auto &item : decoded) lines.append(str(item));
        root["proxies"] = linksToNodes(lines);
    } else {
        root["proxies"] = decoded;
    }
    return root;
}

void validateShape(const Node &root, bool downloaded) {
    for (auto key : {"proxies", "proxy-groups", "rules"})
        if (root[key] && !root[key].IsSequence()) throw badFormat;
    for (auto key : {"proxy-providers", "rule-providers", "dns"})
        if (root[key] && !root[key].IsMap()) throw badFormat;
    auto present = [&](const char *key) { return root[key] && root[key].size(); };
    if (!present("proxies") && !present("proxy-providers") &&
        (downloaded || (!present("proxy-groups") && !present("rules")))) throw badFormat;
}

void defaultRoutes(Node root) {
    if (root["rules"].size()) return;
    if (root["proxy-groups"].size()) {
        root["rules"].push_back("MATCH,GLOBAL");
        return;
    }
    Node group;
    QSet<QString> names;
    for (const auto &node : root["proxies"]) {
        if (!node.IsMap()) throw invalidNode;
        names.insert(str(node["name"]));
        group["proxies"].push_back(str(node["name"]).toStdString());
    }
    for (const auto &item : root["proxy-providers"])
        group["use"].push_back(item.first.Scalar());
    QString name = "PROXY";
    for (int i = 2; names.contains(name); ++i) name = "PROXY " + QString::number(i);
    group["name"] = name.toStdString();
    group["type"] = "select";
    group["empty-fallback"] = "REJECT";
    root["proxy-groups"].push_back(group);
    root["rules"].push_back(("MATCH," + name).toStdString());
}

void checkNode(const Node &node) {
    if (!node.IsMap() || str(node["name"]).isEmpty() || str(node["type"]).isEmpty()) throw invalidNode;
    if (node["port"]) {
        const int port = str(node["port"]).toInt();
        if (port < 1 || port > 65535) throw invalidNode;
    }
}


Preview summarize(const Node &root) {
    Preview result;
    for (const auto &node : root["proxies"]) {
        checkNode(node);
        if (!result.nodeCount++) result.defaultGlobal = str(node["name"]);
    }
    for (const auto &pair : root["proxy-providers"]) {
        if (str(pair.second["type"]) != "inline") continue;
        if (!pair.second["payload"].size()) throw invalidNode;
        for (const auto &item : pair.second["payload"]) {
            checkNode(item);
            ++result.nodeCount;
        }
    }
    bool explicitGlobal = false;
    for (const auto &group : root["proxy-groups"]) {
        const auto name = str(group["name"]);
        if (name.isEmpty() || str(group["type"]).isEmpty()) throw badFormat;
        if (!result.groupCount++) result.defaultGlobal = name;
        result.groupNames.insert(name);
        if (result.ruleTarget.isEmpty() && str(group["hidden"]).compare("true", Qt::CaseInsensitive) != 0)
            result.ruleTarget = name;
        explicitGlobal |= name == "GLOBAL";
    }
    if (explicitGlobal) result.defaultGlobal.clear();
    // Remember only the effective catch-all. The dashboard must not parse the
    // subscription again every time it is mounted.
    for (const auto &rule : root["rules"]) {
        const auto text = str(rule);
        const auto comma = text.indexOf(',');
        if (comma < 0) continue;
        const auto type = text.left(comma).trimmed().toUpper();
        if (type != "MATCH" && type != "FINAL") continue;
        const auto target = text.section(',', 1, 1).trimmed();
        if (target.isEmpty()) continue;
        result.ruleTarget = target;
        break;
    }
    if (result.ruleTarget.isEmpty()) result.ruleTarget = "GLOBAL";
    return result;
}

void merge(Node base, const Node &patch) {
    for (const auto &item : patch) {
        const auto &key = item.first.Scalar();
        if (item.second.IsMap() && base[key].IsMap()) merge(base[key], item.second);
        else base[key] = item.second;
    }
}

QStringList lines(const QString &text) {
    QStringList result;
    for (const auto &line : text.split('\n')) {
        auto value = line.trimmed();
        if (!value.isEmpty() && !value.startsWith('#')) result.append(value);
    }
    return result;
}

// Keep the same precedence as mobile-core.MergeProfileOverrides: advanced
// mapping, explicit fields, then rules inserted before the existing rules.
void applyOverrides(Node root, const QJsonObject &options) {
    if (!options["enabled"].toBool()) return;
    const QString invalid = QStringLiteral("覆写内容无效或包含不支持的配置项。");
    if (QJsonDocument(options).toJson(QJsonDocument::Compact).size() > 128 * 1024) throw invalid;
    const auto advanced = options["yaml"].toString().trimmed();
    if (!advanced.isEmpty()) {
        auto patch = document(advanced.toUtf8());
        const QSet<QString> allowed{"dns", "tun", "ipv6", "tcp-concurrent", "sniffer",
            "hosts", "rules", "sub-rules", "proxies", "proxy-groups", "proxy-providers", "rule-providers"};
        for (const auto &field : patch) {
            const auto key = str(field.first);
            if (!allowed.contains(key)) throw invalid;
            if (key == "dns" || key == "tun") {
                if (!field.second.IsMap()) throw invalid;
                for (const auto &child : field.second) {
                    const auto name = str(child.first).toLower();
                    if ((key == "tun" && name != "mtu") || name == "listen" || name == "listen-routing-mark")
                        throw invalid;
                }
            }
        }
        merge(root, patch);
    }
    auto flag = [&](const char *option, const char *parent, const char *key) {
        auto value = options[option].toString();
        if (value.isEmpty() || value == "profile") return;
        if (value != "on" && value != "off") throw invalid;
        auto target = parent ? root[parent] : root;
        target[key] = value == "on";
    };
    flag("ipv6", nullptr, "ipv6");
    flag("concurrent", nullptr, "tcp-concurrent");
    flag("sniffer", "sniffer", "enable");
    flag("dnsEnabled", "dns", "enable");
    flag("dnsIpv6", "dns", "ipv6");
    flag("dnsUseHosts", "dns", "use-hosts");
    flag("dnsUseSystemHosts", "dns", "use-system-hosts");
    flag("dnsRespectRules", "dns", "respect-rules");
    flag("dnsPreferH3", "dns", "prefer-h3");
    if (const int mtu = options["mtu"].toInt()) root["tun"]["mtu"] = mtu;
    if (root["tun"].IsMap() && root["tun"]["mtu"]) {
        int mtu = root["tun"]["mtu"].as<int>();
        if (mtu < 1280 || mtu > 9000) throw invalid;
    }

    auto option = [&](const char *field, const char *key, const QStringList &choices) {
        auto value = options[field].toString();
        if (value.isEmpty() || value == "profile") return;
        if (!choices.contains(value)) throw invalid;
        root["dns"][key] = value.toStdString();
    };
    option("dnsMode", "enhanced-mode", {"normal", "fake-ip", "redir-host"});
    option("dnsCacheAlgorithm", "cache-algorithm", {"arc", "lru"});
    option("fakeIpFilterMode", "fake-ip-filter-mode", {"blacklist", "whitelist", "rule"});
    auto list = [&](const char *field, const char *key) {
        const auto text = options[field].toString().trimmed();
        if (text.isEmpty()) return;
        Node values(YAML::NodeType::Sequence);
        if (text != "[]")
            for (const auto &value : lines(text)) values.push_back(value.toStdString());
        root["dns"][key] = values;
    };
    list("fakeIpFilter", "fake-ip-filter");
    list("defaultNameserver", "default-nameserver");
    list("nameserver", "nameserver");
    list("fallback", "fallback");
    list("proxyServerNameserver", "proxy-server-nameserver");
    list("directNameserver", "direct-nameserver");
    const auto rules = lines(options["prependRules"].toString());
    if (!rules.isEmpty()) {
        Node result(YAML::NodeType::Sequence);
        for (const auto &line : rules) result.push_back(line.toStdString());
        for (const auto &rule : root["rules"]) result.push_back(rule.Scalar());
        root["rules"] = result;
    }
}

// Only copy the routing fields accepted by the Apple client. A subscription
// cannot choose a listener, controller, filesystem path, or capture policy.
Node restricted(const Node &root, bool offline) {
    Node out(YAML::NodeType::Map);
    for (const auto key : {"proxies", "proxy-groups", "hosts", "ipv6", "tcp-concurrent", "unified-delay"})
        if (root[key]) out[key] = root[key];
    if (!offline) {
        for (const auto key : {"rules", "sub-rules", "sniffer"})
            if (root[key]) out[key] = root[key];
        for (const auto &pair : root["dns"]) {
            QString key = str(pair.first).toLower();
            if (key != "listen" && key != "listen-routing-mark")
                out["dns"][key.toStdString()] = pair.second;
        }
    }
    QSet<QString> inlineProviders;
    for (const auto kind : {"proxy-providers", "rule-providers"}) {
        if (offline && std::string_view(kind) == "rule-providers") continue;
        for (const auto &pair : root[kind]) {
            const auto &source = pair.second;
            const auto type = str(source["type"]);
            const auto name = str(pair.first);
            Node provider(YAML::NodeType::Map);
            for (const auto &field : source) {
                const QString key = str(field.first).toLower();
                if (key == "path" || key == "path-in-bundle" || key == "size-limit") continue;
                if (key != str(field.first) && (key == "type" || key == "url")) throw badFormat;
                if (offline && key != "payload" && key != "type") continue;
                provider[key.toStdString()] = field.second;
            }
            if (type == "inline") {
                inlineProviders.insert(name);
            } else {
                if (offline) continue;
                const QUrl address(str(source["url"]), QUrl::StrictMode);
                if (type != "http" || !address.isValid() || address.host().isEmpty() ||
                    address.port() == 0 || !address.userInfo().isEmpty() ||
                    (address.scheme() != "http" && address.scheme() != "https"))
                    throw QStringLiteral("提供器仅支持内联数据或 HTTP、HTTPS 链接。");
                const auto hash = QCryptographicHash::hash(name.toUtf8() + encode(provider),
                                                          QCryptographicHash::Sha256).toHex();
                provider["path"] = std::string("providers/") + kind + "-" + hash.toStdString();
                provider["size-limit"] = 16 * 1024 * 1024;
            }
            out[kind][name.toStdString()] = provider;
        }
    }
    if (offline) {
        for (auto group : out["proxy-groups"]) {
            Node keep(YAML::NodeType::Sequence);
            for (const auto &provider : group["use"])
                if (inlineProviders.contains(str(provider))) keep.push_back(provider.Scalar());
            group.remove("use");
            if (keep.size()) group["use"] = keep;
            if (!keep.size() && !group["proxies"].size() && !group["include-all"].as<bool>(false)
                && !group["include-all-proxies"].as<bool>(false))
                group["proxies"].push_back("REJECT");
            group["type"] = "select";
            group.remove("url");
            group.remove("interval");
        }
    }
    return out;
}
} // namespace

ProfileConfig::Result ProfileConfig::parse(const QByteArray &data, bool downloaded, const QJsonObject &overrides) {
    Result result;
    try {
        auto root = document(data);
        applyOverrides(root, overrides);
        validateShape(root, downloaded);
        defaultRoutes(root);
        result.preview = summarize(root);
        result.yaml = encode(root);
        if (result.yaml.size() > maxBytes) throw tooLarge;
    } catch (const QString &message) {
        result.error = message;
    } catch (const std::exception &) {
        result.error = badFormat; // Never show parser output containing secrets.
    }
    return result;
}

bool ProfileConfig::writeRuntime(const QByteArray &data, const QString &path, int mixedPort,
                                 int controllerPort, const QString &secret, const QString &mode,
                                 bool tun, QString *error, TunOptions *network) {
    try {
        if ((mixedPort && (mixedPort < 1024 || mixedPort > 65535)) ||
            controllerPort < 1 || controllerPort > 65535 || secret.isEmpty() ||
            (mode != "rule" && mode != "global" && mode != "direct")) throw badFormat;
        auto root = document(data);
        validateShape(root, false);
        defaultRoutes(root);
        Node runtime = restricted(root, mixedPort == 0);
        runtime["mixed-port"] = mixedPort;
        runtime["bind-address"] = "127.0.0.1";
        runtime["allow-lan"] = false;
        runtime["external-controller"] = "127.0.0.1:" + std::to_string(controllerPort);
        runtime["secret"] = secret.toStdString();
        runtime["mode"] = mode.toStdString();
        runtime["profile"]["store-selected"] = false;
        runtime["global-ua"] = "mihomo/1.19.35";
        runtime["geo-auto-update"] = false;
        runtime["log-level"] = "info";
        if (tun && mixedPort != 0) {
            if (!network || network->interfaceName.isEmpty() || network->dnsPort < 1024 ||
                network->dnsPort > 65535 || network->dnsPort == mixedPort)
                throw QStringLiteral("TUN 网络接口或 DNS 端口无效。");
            if (root["tun"].IsMap() && root["tun"]["mtu"])
                network->mtu = root["tun"]["mtu"].as<int>();
            if (network->mtu < 1280 || network->mtu > 9000)
                throw QStringLiteral("TUN MTU 必须在 1280 到 9000 之间。");
            // This process always runs as the ordinary user and never opens a
            // TUN. Bind its outbound sockets to the pre-TUN interface to avoid
            // routing its own proxy/DNS requests back into the forwarder.
            const auto nic = network->interfaceName.toStdString();
            runtime["interface-name"] = nic;
            if (runtime["proxies"])
                for (auto proxy : runtime["proxies"]) proxy["interface-name"] = nic;
            if (runtime["proxy-providers"])
                for (auto entry : runtime["proxy-providers"]) entry.second["override"]["interface-name"] = nic;
            Node dns = runtime["dns"];
            if (dns["enable"].as<bool>(true)) {
                dns["enable"] = true;
                dns["listen"] = "127.0.0.1:" + std::to_string(network->dnsPort);
                // Fake-IP and the corresponding reverse map live on the TUN
                // side. This resolver must return real addresses for egress.
                dns["enhanced-mode"] = "redir-host";
                for (auto field : {"nameserver", "proxy-server-nameserver", "default-nameserver",
                                   "direct-nameserver", "fallback"}) {
                    const bool defaults = std::string_view(field) == "nameserver" ||
                                          std::string_view(field) == "proxy-server-nameserver";
                    if (!dns[field] && !defaults) continue;
                    Node servers(YAML::NodeType::Sequence);
                    auto addPhysical = [&] {
                        for (const auto &ip : network->dns) servers.push_back(ip.toStdString());
                    };
                    for (const auto &server : dns[field]) {
                        if (str(server) == "system" || str(server).startsWith("system://"))
                            addPhysical();
                        else
                            servers.push_back(server);
                    }
                    if (!servers.size() && defaults) addPhysical();
                    if (!servers.size() && std::string_view(field) == "nameserver")
                        throw QStringLiteral("默认网卡缺少 DNS，请在配置中提供 DNS 上游。");
                    if (servers.size()) dns[field] = servers;
                    else dns.remove(field);
                }
            } else {
                network->dnsPort = 0;
            }
        }
        const auto bytes = encode(runtime);
        QSaveFile file(path);
        if (!file.open(QIODevice::WriteOnly) || file.write(bytes) != bytes.size() || !file.commit())
            throw QStringLiteral("无法保存运行配置，请检查数据目录。");
        return true;
    } catch (const QString &message) {
        if (error) *error = message;
    } catch (const std::exception &) {
        if (error) *error = badFormat;
    }
    return false;
}
