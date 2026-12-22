package com.liquidglassproxy.client

import android.content.Context
import android.util.AtomicFile
import mobilecore.Mobilecore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.util.UUID
import javax.net.ssl.SSLException

internal open class ProxyError(message: String) : Exception(message)

// An id follows the subscription. Its folder is a specific validated revision.
private data class Profile(
    val id: String,
    val folder: String,
    val name: String,
    val updatedAt: Long,
    val source: String,
    val selections: JSONObject,
    val overrides: JSONObject? = null,
    val overrideRevision: Long = 0,
    val subscription: SubscriptionInfo = SubscriptionInfo(),
    val pinned: Boolean = false,
    val favoriteNodes: Set<String> = emptySet()
) {
    // Keep credentials and private storage paths out of all status responses.
    fun summary(): JSONObject = JSONObject().put("id", id)
        .put("name", name).put("updatedAt", updatedAt)
        .put("local", source.isEmpty()).put("pinned", pinned)
        .put("overridden", overrides?.optBoolean("enabled") == true).put("overrideRevision", overrideRevision)
        .putOpt("remainingPercent", subscription.remainingPercent).putOpt("expiresAt", subscription.expiresAt)

    fun groupsFile(root: File) = AtomicFile(File(File(root, folder),
        "mihomo-groups-$overrideRevision.json"))

    fun withFavorites(): JSONObject = summary().put("favoriteNodes", JSONArray(favoriteNodes.toList()))

    fun record(): JSONObject = withFavorites().put("folder", folder)
        .put("source", source).put("selections", selections).put("overrides", overrides)

    companion object {
        fun read(item: JSONObject): Profile {
            // v0.1.4 stored a single subscription with its own id as the folder.
            val info = item.optJSONObject("profile") ?: item
            val id = item.getString("id")
            val folder = item.optString("folder", id)
            require(folder.matches(Regex("[A-Za-z0-9_-]+")))
            return Profile(
                id, folder, info.getString("name"), info.getLong("updatedAt"),
                item.optString("source"), item.optJSONObject("selections") ?: JSONObject(),
                item.optJSONObject("overrides")?.let { NetworkSettings.overrides(it) },
                item.optLong("overrideRevision", 0L), SubscriptionInfo.read(info::opt), info.optBoolean("pinned"),
                readFavorites(item)
            )
        }

        fun readFavorites(record: JSONObject): Set<String> {
            val names = record.optJSONArray("favoriteNodes") ?: return emptySet()
            require(names.length() <= 4096)
            return buildSet {
                for (i in 0 until names.length()) {
                    val name = names.get(i) as String
                    require(name.isNotBlank() && name.length <= 1024)
                    add(name)
                }
            }
        }
    }
}

// ProxyRuntime serializes every access. Files are staged before the atomic
// index commit, so a failed download or validation leaves every entry intact.
internal class ProfileStore(context: Context) {
    private val app = context.applicationContext
    private val root = File(context.noBackupFilesDir, "profiles").apply { mkdirs() }
    private val pointer = AtomicFile(File(root, "current.json"))
    private var entries = emptyList<Profile>()
    private var current: Profile? = null
    private var editing = false
    private var liveValidation = false
    private var stagedNetwork: JSONObject? = null
    private var validated: Profile? = null
    var mode: String = "rule"
        private set
    val profile: JSONObject?
        get() = current?.withFavorites()
    private val active: File?
        get() = current?.let { File(root, it.folder) }
    private val selections: JSONObject
        get() = current?.selections ?: JSONObject()

    init {
        val index = try {
            JSONObject(pointer.readFully().toString(Charsets.UTF_8))
        } catch (_: java.io.FileNotFoundException) {
            JSONObject()
        }
        mode = index.optString("mode", mode)
        val records = index.optJSONArray("profiles")
        if (records != null) {
            entries = List(records.length()) { Profile.read(records.getJSONObject(it)) }
            current = entries.find { it.id == index.optString("id") } ?: entries.firstOrNull()
        } else if (index.has("profile")) {
            val legacy = Profile.read(index)
            persist(listOf(legacy), legacy)
        }
        val retained = entries.mapTo(mutableSetOf()) { it.folder }
        root.listFiles()?.filter { it.isDirectory && it.name !in retained }?.forEach { it.deleteRecursively() }
    }

    // ProxyRuntime serializes this transaction. New directories and group
    // caches are private until the tunnel has accepted the selected revision.
    // On failure the old index, settings and profile files remain available.
    fun <T> edit(live: Boolean, restart: () -> Unit, change: ProfileStore.() -> T): T {
        check(!editing)
        val previous = entries
        val selected = current
        val oldMode = mode
        editing = true
        liveValidation = live
        try {
            val result = change()
            val network = stagedNetwork
            if (network != null || current !== selected) {
                if (current !== validated) validateCurrent(live)
                if (live) restart()
            }
            val commit = {
                if (entries !== previous || current !== selected || mode != oldMode) writeIndex(entries, current, mode)
            }
            if (network == null) commit() else NetworkSettings.replaceForRestore(app, network, commit)
            discard(previous, entries)
            return result
        } catch (e: Exception) {
            val failed = entries
            entries = previous
            current = selected
            mode = oldMode
            discard(failed, previous)
            throw e
        } finally {
            editing = false
            liveValidation = false
            stagedNetwork = null
            validated = null
        }
    }

    // Remove superseded files only after committing or abandoning the edit.
    private fun discard(old: List<Profile>, retained: List<Profile>) {
        if (old === retained) return
        val folders = retained.associateBy { it.folder }
        for (item in old) runCatching {
            val kept = folders[item.folder]
            if (kept == null) File(root, item.folder).deleteRecursively()
            else if (kept.overrideRevision != item.overrideRevision) item.groupsFile(root).delete()
        }
    }

    fun networkSettings(): JSONObject = stagedNetwork ?: NetworkSettings.read(app)

    fun setNetwork(input: JSONObject) {
        check(editing)
        stagedNetwork = NetworkSettings.validate(input)
    }

    fun validateCurrent(live: Boolean) {
        val item = current ?: return
        val home = File(root, "${item.folder}/core")
        installGeoData(home)
        try {
            validate(readSource(item.id), home, options(item), live)
        } catch (_: Exception) {
            throw ProxyError("当前配置与网络设置或分流资源不兼容。")
        }
    }

    private fun validate(yaml: String, home: File, options: String? = null, live: Boolean = liveValidation): String =
        when {
            live -> validateWhileConnected(app, home, options)
            options == null -> Mobilecore.validate(yaml, home.absolutePath)
            else -> Mobilecore.validateNetwork(yaml, home.absolutePath, options)
        }

    fun list(): JSONArray = JSONArray(entries.map { it.summary() })

    fun resourceHome(): File? = active?.let { File(it, "core") }

    // This private snapshot is passed only to the Android backup writer.
    // Neither subscription URLs nor YAML are sent back in the restore preview.
    fun backup(): JSONObject {
        val items = JSONArray()
        var bytes = 0L
        if (entries.size > MAX_BACKUP_PROFILES) throw ProxyError("备份最多支持 64 份配置。")
        for (item in entries) {
            val file = File(root, "${item.folder}/config.yaml")
            bytes += file.length()
            if (bytes > BackupCodec.MAX_PAYLOAD) throw ProxyError("备份超过 16 MB，请减少配置后重试。")
            items.put(item.withFavorites().put("source", item.source).put("selections", item.selections)
                .put("overrides", item.overrides).put("yaml", file.readText()))
        }
        return JSONObject().put("profiles", items).put("id", current?.id ?: "").put("mode", mode)
    }

    // Build every profile in a fresh directory. Imported metadata never supplies
    // a file path, and the old index remains authoritative until the last write.
    fun restore(snapshot: JSONObject, network: JSONObject) {
        setNetwork(network)
        val list = snapshot.getJSONArray("profiles")
        val selected = snapshot.requiredString("id")
        val nextMode = snapshot.requiredString("mode")
        require(nextMode in setOf("rule", "global", "direct"))
        require(list.length() <= MAX_BACKUP_PROFILES)
        val staged = mutableListOf<File>()
        val ids = mutableSetOf<String>()
        try {
            val next = List(list.length()) { i ->
                val record = list.getJSONObject(i)
                val id = record.requiredString("id")
                val source = record.requiredString("source")
                val name = record.requiredString("name")
                val stamp = record.get("updatedAt")
                val choices = record.getJSONObject("selections")
                val yaml = record.requiredString("yaml")
                require(id.matches(Regex("[A-Za-z0-9_-]{1,128}")) && ids.add(id))
                require(name.isNotBlank() && name.length <= 512)
                require((stamp is Long || stamp is Int) && record.getLong("updatedAt") >= 0)
                if (source.isNotEmpty()) secureSubscriptionUrl(source) // Older local entries may lack a URL.
                for (group in choices.keys()) require(group.isNotBlank() && choices.requiredString(group).isNotBlank())
                require(yaml.isNotBlank() && yaml.toByteArray().size <= 4 * 1024 * 1024)
                val folder = File(root, UUID.randomUUID().toString())
                check(folder.mkdir())
                staged += folder
                val overrides = if (record.has("overrides")) NetworkSettings.overrides(record.getJSONObject("overrides")) else null
                val item = Profile(id, folder.name, name, record.getLong("updatedAt"), source, choices, overrides,
                    subscription = SubscriptionInfo.read(record::opt), pinned = record.optBoolean("pinned"),
                    favoriteNodes = Profile.readFavorites(record))
                saveValidated(item, yaml, network)
                item
            }
            require(if (next.isEmpty()) selected.isEmpty() else selected in ids)
            persist(next, next.find { it.id == selected }, nextMode)
        } catch (e: Exception) {
            staged.forEach { it.deleteRecursively() }
            throw e
        }
    }

    private fun JSONObject.requiredString(key: String) = get(key) as String

    private companion object {
        const val MAX_BACKUP_PROFILES = 64
    }

    private fun find(id: String): Profile =
        entries.find { it.id == id } ?: throw ProxyError("找不到此配置，请刷新后重试。")

    // Inspecting YAML only needs the saved overrides, not a second full parse
    // of the node catalog, network plan and inherited settings.
    fun sourceOverrides(id: String): String? =
        find(id).overrides?.takeIf { it.optBoolean("enabled") }?.toString()

    fun readSource(id: String): String {
        val folder = File(root, find(id).folder)
        return File(folder, "config.yaml").readText()
    }

    private fun options(item: Profile, network: JSONObject = networkSettings()) =
        JSONObject(network.toString()).put("overrides", item.overrides).toString()

    fun inspectOffline(options: String): String {
        val profile = current ?: throw ProxyError("请先添加配置。")
        return Mobilecore.offlineRules(readSource(profile.id), options(profile), options)
    }

    fun activeDnsEnabled(): Boolean? {
        val item = current ?: return null
        // An unreadable subscription should not lock the device settings page.
        return runCatching {
            JSONObject(Mobilecore.networkPlan(readSource(item.id), options(item))).getBoolean("dnsEnabled")
        }.getOrNull()
    }

    fun overrides(id: String): JSONObject {
        val item = find(id)
        return try {
            val source = readSource(id)
            JSONObject().put("options", item.overrides ?: NetworkSettings.overrides())
                .put("inherited", JSONObject(Mobilecore.profileDefaults(source)))
                .put("catalog", JSONObject(Mobilecore.routeCatalog(source)))
                .put("effective", JSONObject(Mobilecore.networkPlan(source, options(item))))
        } catch (_: Exception) {
            throw ProxyError("无法读取网络配置，请检查配置覆写。")
        }
    }

    fun setOverrides(id: String, input: JSONObject) {
        val item = find(id)
        val fields = NetworkSettings.overrides(input)
        val defaults = NetworkSettings.overrides()
        val next = item.copy(
            overrides = fields.takeUnless { defaults.keys().asSequence().all { key -> fields.get(key).toString() == defaults.get(key).toString() } },
            overrideRevision = item.overrideRevision + 1
        )
        val home = File(root, "${item.folder}/core")
        installGeoData(home)
        val groups = try {
            validate(readSource(id), home, options(next))
        } catch (_: Exception) {
            throw ProxyError("覆写无效，请检查 YAML、规则、DNS 和 MTU。仅支持路由相关配置。")
        }
        // Stage a different cache file before the atomic index commit. A
        // rejected edit cannot replace a working offline group list.
        try {
            next.groupsFile(root).replace(groups)
            persist(entries.map { if (it.id == id) next else it }, if (current?.id == id) next else current)
        } catch (_: IOException) {
            next.groupsFile(root).delete()
            throw ProxyError("无法保存配置覆写。")
        }
        validated = next
    }

    fun activate(id: String) = persist(entries, find(id))

    fun subscriptionLink(id: String): String =
        find(id).source.takeIf { it.isNotBlank() } ?: throw ProxyError("本地配置没有订阅链接。")

    fun changeSubscription(id: String, value: String) {
        val item = find(id)
        if (item.source.isEmpty()) throw ProxyError("本地配置没有订阅链接。")
        val url = secureSubscriptionUrl(value)
        if (entries.any { it.id != id && it.source.isNotEmpty() &&
                subscriptionIdentity(secureSubscriptionUrl(it.source)) == subscriptionIdentity(url) }) {
            throw ProxyError("这条订阅链接已经添加。")
        }
        if (item.source == url.toExternalForm()) return
        // Use the standard validated replacement and live rollback transaction.
        // Never activate a different profile merely because its URL changed.
        replace(url, item, current?.id == id)
    }

    fun refresh(id: String) {
        val item = find(id)
        if (item.source.isEmpty()) throw ProxyError("本地配置无需同步。")
        replace(secureSubscriptionUrl(item.source), item, current?.id == id)
    }

    fun refreshAll(): List<String> {
        if (entries.isEmpty()) throw ProxyError("请先导入配置。")
        val ids = entries.filter { it.source.isNotEmpty() }.map { it.id }
        if (ids.isEmpty()) return emptyList()
        val failed = mutableListOf<String>()
        for (id in ids) {
            try {
                refresh(id)
            } catch (_: Exception) {
                failed.add(id)
            }
        }
        if (failed.size == ids.size) throw ProxyError("所有配置更新失败，已保留原配置。")
        return failed
    }

    private fun customName(name: String): String? {
        val custom = name.trim().ifBlank { null }
        if (custom != null && (custom.length > 128 || custom.any { it.isISOControl() })) {
            throw ProxyError("配置名称不能包含控制字符，长度不能超过 128 个字符。")
        }
        return custom
    }

    // Metadata edits use the same atomic index and leave the live connection alone.
    fun organize(id: String, name: String?, pinned: Boolean?) {
        val item = find(id)
        val title = if (name == null) item.name else customName(name) ?: throw ProxyError("请输入配置名称。")
        val updated = item.copy(name = title, pinned = pinned ?: item.pinned)
        persist(entries.map { if (it.id == id) updated else it }, if (current?.id == id) updated else current)
    }

    fun favorite(id: String, node: String, enabled: Boolean) {
        val item = current?.takeIf { it.id == id } ?: throw ProxyError("请先导入配置。")
        require(node.isNotBlank() && node.length <= 1024)
        val favorites = if (enabled) item.favoriteNodes + node else item.favoriteNodes - node
        require(favorites.size <= 4096)
        val updated = item.copy(favoriteNodes = favorites)
        persist(entries.map { if (it.id == id) updated else it }, updated)
    }

    fun importLocal(content: String, encoded: Boolean, name: String) {
        val title = customName(name) ?: nextName("Local")
        val yaml = localProfileText(content, encoded)
        val folder = File(root, UUID.randomUUID().toString())
        val item = Profile(folder.name, folder.name, title, System.currentTimeMillis(), "", JSONObject())
        try {
            saveValidated(item, yaml, networkSettings())
            persist(entries + item, item)
        } finally {
            if (entries.none { it.folder == folder.name }) folder.deleteRecursively()
        }
    }

    fun download(source: String, name: String) {
        val url = secureSubscriptionUrl(source)
        replace(url, entries.find { it.source == url.toString() }, true, customName(name))
    }

    private fun nextName(host: String): String {
        val used = entries.mapTo(mutableSetOf()) { it.name }
        var name = host
        var number = 2
        while (name in used) name = "$host (${number++})"
        return name
    }

    private fun replace(url: URL, previous: Profile?, activate: Boolean, name: String? = null) {
        val candidate = File(root, UUID.randomUUID().toString())
        val replacement = try {
            fetchSubscription(url) { yaml, subscription ->
                val item = Profile(
                    previous?.id ?: candidate.name, candidate.name,
                    name ?: previous?.name ?: nextName(url.host), System.currentTimeMillis(),
                    url.toString(), previous?.selections ?: JSONObject(), previous?.overrides,
                    previous?.overrideRevision ?: 0, subscription, previous?.pinned ?: false,
                    previous?.favoriteNodes.orEmpty()
                )
                try {
                    saveValidated(item, yaml, NetworkSettings.read(app))
                } catch (error: Exception) {
                    candidate.deleteRecursively()
                    throw error
                }
                item
            }
        } catch (error: ProxyError) {
            throw error
        } catch (_: UnknownHostException) {
            throw ProxyError("无法解析订阅域名，请检查网络和 DNS 设置。")
        } catch (_: SocketTimeoutException) {
            throw ProxyError("连接订阅服务器超时，请稍后重试或切换网络。")
        } catch (_: SSLException) {
            throw ProxyError("订阅服务器的 HTTPS 安全连接失败，请检查证书和设备时间。")
        } catch (_: ConnectException) {
            throw ProxyError("无法连接订阅服务器，请检查端口和网络。")
        } catch (_: Exception) {
            throw ProxyError("下载失败，请检查网络和订阅链接。")
        }
        try {
            val next = if (previous == null) entries + replacement
                else entries.map { if (it.id == previous.id) replacement else it }
            persist(next, if (activate) replacement else current)
        } finally {
            if (entries.none { it.folder == candidate.name }) candidate.deleteRecursively()
        }
    }

    private fun saveValidated(item: Profile, yaml: String, network: JSONObject) {
        val folder = File(root, item.folder)
        val home = File(folder, "core")
        check(home.mkdirs())
        installGeoData(home)
        File(folder, "config.yaml").writeText(yaml)
        try {
            validate(yaml, home)
        } catch (_: Exception) {
            throw SubscriptionValidationError()
        }
        val effective = try {
            validate(yaml, home, options(item, network))
        } catch (_: Exception) {
            throw ProxyError("更新后的配置与覆写不兼容，已保留原配置。")
        }
        item.groupsFile(root).replace(effective)
        validated = item
    }

    fun remove(id: String) {
        find(id)
        val remaining = entries.filterNot { it.id == id }
        persist(remaining, if (current?.id == id) remaining.firstOrNull() else current)
    }

    fun updateMode(value: String) = persist(entries, current, value)

    fun select(group: String, name: String) {
        val item = current ?: throw ProxyError("请先导入配置。")
        val selected = item.copy(selections = JSONObject(item.selections.toString()).put(group, name))
        persist(entries.map { if (it.id == item.id) selected else it }, selected)
    }

    // Cached groups from another engine can lack dynamically included
    // nodes or report a different default. Rebuild once from the saved YAML.
    private fun cachedGroups(item: Profile): JSONArray {
        val folder = File(root, item.folder)
        val cache = item.groupsFile(root)
        val legacy = try {
            val saved = JSONArray(cache.readFully().toString(Charsets.UTF_8))
            if (saved.length() == 0 || saved.optJSONObject(0)?.has("dialers") == true) return saved
            saved
        } catch (_: Exception) { null }
        val groups = try {
            val home = File(folder, "core")
            installGeoData(home)
            JSONArray(Mobilecore.validateNetwork(readSource(item.id), home.absolutePath, options(item)))
        } catch (_: Exception) {
            return legacy ?: throw ProxyError("无法读取策略组，请更新配置。")
        }
        // Upgrade old offline previews once while retaining provider nodes cached
        // at the last successful connection. A failed refresh keeps the old cache.
        if (legacy != null) {
            val routes = (0 until groups.length()).map { groups.getJSONObject(it) }.associateBy { it.getString("name") }
            for (i in 0 until legacy.length()) {
                val group = legacy.getJSONObject(i)
                val fresh = routes[group.getString("name")]
                group.put("dialers", fresh?.optJSONObject("dialers") ?: JSONObject.NULL)
                val types = group.optJSONObject("types") ?: JSONObject()
                fresh?.optJSONObject("types")?.let { source ->
                    source.keys().forEach { name -> types.put(name, source.getString(name)) }
                }
                group.put("types", types)
            }
        }
        val result = legacy ?: groups
        try {
            cache.replace(result.toString())
        } catch (_: IOException) {
            // The cache is optional.
        }
        return result
    }

    fun groups(): JSONArray {
        val items = cachedGroups(current ?: return JSONArray())
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            if (!item.optBoolean("selectable", true)) continue
            val preferred = selections.optString(item.getString("name"))
            if (preferred.isNotEmpty() && item.getJSONArray("options").containsName(preferred)) {
                item.put("selected", preferred)
            }
        }
        return items
    }

    fun testDelay(group: String, name: String, subset: String): String {
        val folder = active ?: throw ProxyError("请先导入配置。")
        installGeoData(File(folder, "core"))
        Mobilecore.configureNetwork(options(checkNotNull(current)))
        return Mobilecore.startFilteredDelayTest(
            File(folder, "config.yaml").readText(),
            File(folder, "core").absolutePath,
            group, name, selections.toString(), subset
        )
    }

    fun start(network: JSONObject, protector: mobilecore.Protector, establish: (JSONObject) -> Int) {
        val item = current ?: throw ProxyError("请先导入配置。")
        val home = File(root, "${item.folder}/core")
        installGeoData(home)
        val yaml = readSource(item.id)
        val settings = options(item, network)
        val plan = try {
            Mobilecore.configureNetwork(settings)
            JSONObject(Mobilecore.networkPlan(yaml, settings))
        } catch (_: Exception) {
            throw ProxyError("无法读取网络配置，请检查配置覆写。")
        }
        if (plan.getBoolean("systemProxy")) {
            // Own the loopback port before Android publishes it to apps.
            // ProxyRuntime calls stop even if establishing the interface fails.
            try {
                Mobilecore.reserveProxy()
            } catch (_: Exception) {
                throw ProxyError("无法启动系统代理，请检查端口是否被占用。")
            }
        }
        val fd = establish(plan)
        Mobilecore.startWithSelections(yaml, home.absolutePath, fd.toLong(), protector, mode, selections.toString())
        // Remote providers populate their options only after the core starts.
        // Keep these choices available on the next offline launch.
        val groups = Mobilecore.groups()
        val cache = item.groupsFile(root)
        try {
            if (!cache.baseFile.isFile || cache.readFully().toString(Charsets.UTF_8) != groups) cache.replace(groups)
        } catch (_: java.io.IOException) {
            // A failure to update this optional cache should leave the tunnel usable.
        }
    }

    private fun installGeoData(home: File) = ResourceFiles.install(app, home)

    private fun persist(next: List<Profile>, selected: Profile?, nextMode: String = mode) {
        if (!editing) writeIndex(next, selected, nextMode)
        entries = next
        current = selected
        mode = nextMode
    }

    private fun writeIndex(next: List<Profile>, selected: Profile?, nextMode: String) {
        val index = JSONObject().put("mode", nextMode).put("id", selected?.id)
            .put("profiles", JSONArray(next.map { it.record() }))
        pointer.replace(index.toString())
    }

    private fun AtomicFile.replace(data: String) {
        val out = startWrite()
        try {
            out.write(data.toByteArray())
            finishWrite(out)
        } catch (error: Exception) {
            failWrite(out)
            throw error
        }
    }

}

internal fun JSONArray.containsName(name: String): Boolean =
    (0 until length()).any { getString(it) == name }
