package com.liquidglassproxy.client

import android.app.Activity
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.plugin.JSObject
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.SocketTimeoutException
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.zip.ZipFile
import javax.net.ssl.HttpsURLConnection

internal class UpdateFileProvider : FileProvider()

internal object AndroidUpdates {
    private const val REPOSITORY = "https://github.com/Jsjismsk/Lgclash"
    private const val RELEASE_ENDPOINT = "https://api.github.com/repos/Jsjismsk/Lgclash/releases/latest"
    private const val APK_TYPE = "application/vnd.android.package-archive"
    private const val MAX_METADATA = 2 * 1024 * 1024L
    private const val MAX_APK = 160 * 1024 * 1024L
    private const val DOWNLOAD_TIMEOUT = 8 * 60 * 1000L
    private val assetHosts = setOf("release-assets.githubusercontent.com", "objects.githubusercontent.com")
    private val apkDigest = Regex("[a-f0-9]{64}")
    private val stableVersion = Regex("(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})")
    private val worker = ThreadPoolExecutor(
        1, 1, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(2)
    )
    private var installerFile: File? = null

    internal data class Version(val major: Int, val minor: Int, val patch: Int) : Comparable<Version> {
        override fun compareTo(other: Version) = compareValuesBy(this, other, Version::major, Version::minor, Version::patch)
        override fun toString() = "$major.$minor.$patch"
    }

    internal data class Asset(val url: URL, val size: Long, val digest: String)
    internal data class Release(val version: Version, val url: String, val asset: Asset?)

    fun execute(action: () -> Unit) = worker.execute(action)

    fun check(app: Context): JSObject {
        val installed = installedPackage(app)
        val current = installedVersion(installed)
        val release = fetchRelease()
        val available = release.version > current && Build.SUPPORTED_ABIS.contains("arm64-v8a")
        val asset = if (available) release.asset ?: throw ProxyError("发布页没有有效的 ARM64 安装包。") else null
        val ready = asset != null && cachedApk(app, release.version, asset, installed) != null
        return JSObject()
            .put("currentVersion", current.toString())
            .put("latestVersion", release.version.toString())
            .put("available", available)
            .put("releaseUrl", release.url)
            .put("ready", ready)
            .put("canInstall", canInstall(app))
            .apply { if (asset != null) put("assetSize", asset.size) }
    }

    fun download(app: Context, rawVersion: String): JSObject {
        val version = parseVersion(rawVersion)
        val installed = installedPackage(app)
        requireUpgrade(installed, version)
        val release = fetchRelease()
        if (release.version != version) throw ProxyError("发布版本已变化，请重新检查更新。")
        val asset = release.asset ?: throw ProxyError("发布页没有有效的 ARM64 安装包。")
        if (cachedApk(app, version, asset, installed) == null) {
            downloadApk(app, version, asset, installed)
        }
        return JSObject().put("version", version.toString()).put("ready", true).put("canInstall", canInstall(app))
    }

    // Runs off the UI thread. The returned file was published only after successful verification.
    fun readyToInstall(app: Context, rawVersion: String): File {
        val version = parseVersion(rawVersion)
        val installed = installedPackage(app)
        requireUpgrade(installed, version)
        val prefix = "${version}-"
        val file = apkDirectory(app).listFiles()?.filter {
            it.name.startsWith(prefix) && it.name.endsWith(".apk") &&
                apkDigest.matches(it.name.removePrefix(prefix).removeSuffix(".apk"))
        }?.maxByOrNull { it.lastModified() } ?: throw ProxyError("安装包缓存已清理，请重新下载。")
        val digest = file.name.removePrefix(prefix).removeSuffix(".apk")
        try {
            if (file.length() !in 1..MAX_APK || fileDigest(file, file.length()) != digest) throw integrityError()
            verifyApk(app, file, version, installed)
        } catch (error: Exception) {
            file.delete()
            throw error
        }
        installerFile = file
        return file
    }

    @Suppress("DEPRECATION")
    fun install(activity: Activity, file: File): JSObject {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstall(activity)) {
            val source = Uri.fromParts("package", activity.packageName, null)
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, source))
            return JSObject().put("launched", false).put("needsPermission", true)
        }
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, APK_TYPE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val installer = activity.packageManager.resolveActivity(
            intent, PackageManager.MATCH_DEFAULT_ONLY or PackageManager.MATCH_SYSTEM_ONLY
        )?.activityInfo ?: throw ProxyError("设备未提供系统安装组件。")
        intent.component = ComponentName(installer.packageName, installer.name)
        intent.clipData = ClipData.newRawUri("Lgclash", uri)
        activity.startActivity(intent)
        return JSObject().put("launched", true).put("needsPermission", false)
    }

    internal fun parseVersion(text: String): Version {
        val match = stableVersion.matchEntire(text) ?: throw ProxyError("更新版本号无效。")
        val (major, minor, patch) = match.destructured
        return Version(major.toInt(), minor.toInt(), patch.toInt())
    }

    internal fun parseRelease(body: JSONObject): Release {
        val tag = body.getString("tag_name")
        if (!tag.startsWith('v') || body.getBoolean("draft") || body.getBoolean("prerelease")) {
            throw ProxyError("发布页没有稳定版本。")
        }
        val version = parseVersion(tag.drop(1))
        val filename = "Lgclash-$tag-android-arm64-v8a.apk"
        val url = "$REPOSITORY/releases/download/$tag/$filename"
        val assets = body.getJSONArray("assets")
        val matches = (0 until assets.length()).mapNotNull { assets.optJSONObject(it) }
            .filter { it.optString("name") == filename }
        val candidate = matches.singleOrNull()
        val asset = candidate?.let {
            val size = it.optLong("size", 0)
            val reportedDigest = it.optString("digest")
            val digest = reportedDigest.removePrefix("sha256:")
            if (it.optString("browser_download_url") == url && it.optString("state") == "uploaded" &&
                reportedDigest.startsWith("sha256:") && apkDigest.matches(digest) && size in 1..MAX_APK
            ) Asset(URL(url), size, digest) else null
        }
        return Release(version, "$REPOSITORY/releases/tag/$tag", asset)
    }

    private fun fetchRelease(): Release = fetch(URL(RELEASE_ENDPOINT), "application/vnd.github+json", emptySet()) { connection ->
        val bytes = ByteArrayOutputStream()
        connection.inputStream.use { copyLimited(it, bytes, MAX_METADATA, 45_000L) }
        parseRelease(JSONObject(bytes.toString(Charsets.UTF_8.name())))
    }

    private fun downloadApk(app: Context, version: Version, asset: Asset, installed: PackageInfo) {
        val directory = apkDirectory(app)
        if (!directory.isDirectory && !directory.mkdirs()) throw ProxyError("无法创建更新缓存，请检查存储空间。")
        val staging = directory.parentFile ?: throw ProxyError("无法打开更新缓存。")
        val partial = File(staging, "download.apk")
        val target = assetFile(app, version, asset)
        try {
            val digest = fetch(asset.url, "application/octet-stream", assetHosts) { connection ->
                val contentLength = connection.getHeaderField("Content-Length")?.toLongOrNull()
                if (contentLength != null && contentLength != asset.size) throw integrityError()
                FileOutputStream(partial).use { output ->
                    val result = connection.inputStream.use { copyLimited(it, output, asset.size, DOWNLOAD_TIMEOUT) }
                    if (result.first != asset.size) throw integrityError()
                    output.fd.sync()
                    result.second
                }
            }
            if (digest != asset.digest) throw integrityError()
            verifyApk(app, partial, version, installed)
            if (!partial.renameTo(target)) throw ProxyError("无法保存已验证的安装包。")
            // The installer may read the previous file after a replacement download finishes.
            directory.listFiles()?.filter { it != target && it != installerFile }?.forEach { it.delete() }
        } finally {
            partial.delete()
        }
    }

    private fun assetFile(app: Context, version: Version, asset: Asset) =
        File(apkDirectory(app), "$version-${asset.digest}.apk")

    private fun cachedApk(app: Context, version: Version, asset: Asset, installed: PackageInfo): File? {
        val file = assetFile(app, version, asset)
        if (!file.isFile) return null
        return try {
            if (file.length() != asset.size || fileDigest(file, asset.size) != asset.digest) throw integrityError()
            verifyApk(app, file, version, installed)
            file
        } catch (_: Exception) {
            file.delete()
            null
        }
    }

    private fun apkDirectory(app: Context) = File(app.cacheDir, "lgclash-updates/apk")

    private fun fileDigest(file: File, limit: Long) =
        file.inputStream().use { copyLimited(it, null, limit, 60_000L).second }

    private fun copyLimited(
        input: InputStream, output: OutputStream?, limit: Long, timeout: Long
    ): Pair<Long, String> {
        val buffer = ByteArray(64 * 1024)
        val hash = MessageDigest.getInstance("SHA-256")
        val deadline = SystemClock.elapsedRealtime() + timeout
        var size = 0L
        while (true) {
            if (SystemClock.elapsedRealtime() > deadline) throw SocketTimeoutException()
            val read = input.read(buffer)
            if (read < 0) break
            size += read
            if (size > limit) throw ProxyError("更新文件大小超出预期。")
            output?.write(buffer, 0, read)
            hash.update(buffer, 0, read)
        }
        return size to hash.digest().joinToString("") { "%02x".format(it) }
    }

    private fun <T> fetch(
        url: URL, accept: String, redirectHosts: Set<String>, body: (HttpsURLConnection) -> T
    ): T {
        var address = url
        repeat(5) {
            val connection = address.openConnection() as HttpsURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 12_000
                connection.readTimeout = 20_000
                connection.setRequestProperty("User-Agent", "Lgclash Android Updater")
                connection.setRequestProperty("Accept", accept)
                connection.setRequestProperty("Accept-Encoding", "identity")
                when (val status = connection.responseCode) {
                    200 -> return body(connection)
                    301, 302, 303, 307, 308 -> {
                        val location = connection.getHeaderField("Location") ?: throw downloadError()
                        val next = URL(address, location)
                        if (next.protocol != "https" || next.host !in redirectHosts ||
                            next.port !in listOf(-1, 443) || next.userInfo != null
                        ) throw downloadError()
                        address = next
                    }
                    429 -> throw ProxyError("检查更新过于频繁，请稍后重试。")
                    403 -> if (connection.getHeaderField("X-RateLimit-Remaining") == "0") {
                        throw ProxyError("检查更新过于频繁，请稍后重试。")
                    } else throw downloadError()
                    else -> throw ProxyError("GitHub 更新请求失败（HTTP $status）。")
                }
            } finally {
                connection.disconnect()
            }
        }
        throw downloadError()
    }

    @Suppress("DEPRECATION")
    private fun signingFlags() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        PackageManager.GET_SIGNING_CERTIFICATES
    } else PackageManager.GET_SIGNATURES

    @Suppress("DEPRECATION")
    private fun installedPackage(app: Context) = app.packageManager.getPackageInfo(app.packageName, signingFlags())

    private fun installedVersion(info: PackageInfo) = parseVersion(info.versionName.orEmpty())

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo) =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo): Set<Signature> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners.orEmpty().toSet()
        else info.signatures.orEmpty().toSet()

    private fun requireUpgrade(installed: PackageInfo, version: Version) {
        if (version <= installedVersion(installed)) throw ProxyError("已安装此版本或更新的版本。")
        if (!Build.SUPPORTED_ABIS.contains("arm64-v8a")) throw ProxyError("此设备无法安装 ARM64 更新。")
    }

    @Suppress("DEPRECATION")
    internal fun verifyApk(app: Context, file: File, version: Version, installed: PackageInfo = installedPackage(app)) {
        val candidate = app.packageManager.getPackageArchiveInfo(file.absolutePath, signingFlags()) ?: throw integrityError()
        if (candidate.packageName != app.packageName || candidate.versionName != version.toString() ||
            versionCode(candidate) <= versionCode(installed)
        ) throw ProxyError("安装包的应用标识或版本不匹配。")
        val trusted = signers(installed)
        if (trusted.isEmpty() || signers(candidate) != trusted) throw ProxyError("安装包签名与当前应用不一致。")
        val arm64 = ZipFile(file).use { archive ->
            archive.entries().asSequence().any { it.name.startsWith("lib/arm64-v8a/") && it.name.endsWith(".so") }
        }
        if (!arm64) throw ProxyError("安装包没有 ARM64 原生库。")
    }

    private fun canInstall(app: Context) =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || app.packageManager.canRequestPackageInstalls()

    private fun integrityError() = ProxyError("安装包完整性校验失败，请重新下载。")
    private fun downloadError() = ProxyError("无法访问 GitHub 更新，请检查网络后重试。")
}
