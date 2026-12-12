package com.liquidglassproxy.client

import android.app.Activity
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.activity.result.ActivityResult
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import org.json.JSONObject
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

internal object BackupFiles {
    private const val TTL = 5 * 60_000L
    private data class Preview(val token: String, val expiry: Long, val profiles: JSONObject, val network: JSONObject)
    private var pending: Preview? = null

    fun choose(host: Activity, invoke: Invoke, export: Boolean, launch: (Intent, String) -> Unit) {
        host.runOnUiThread {
            try {
                val pick = Intent(if (export) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                pick.type = if (export) "application/octet-stream" else "*/*"
                if (export) {
                    val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())
                    pick.putExtra(Intent.EXTRA_TITLE, "Lscla-$stamp.lscla")
                }
                launch(pick, "onBackupFile")
            } catch (_: Exception) {
                invoke.reject("无法打开系统文件选择器。")
            }
        }
    }

    fun picked(context: Context, invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.resolve(JSObject().put("cancelled", true))
            return
        }
        val uri = result.data?.data
        if (uri == null || uri.scheme != ContentResolver.SCHEME_CONTENT) {
            invoke.reject("无法访问所选文件，请选择本地文件。")
            return
        }
        ProxyRuntime.execute(context, invoke) {
            val args = invoke.getArgs()
            val password = args.getString("password")
            if (args.has("settings")) {
                val profiles = backupProfiles()
                val data = JSONObject().put("createdAt", System.currentTimeMillis())
                    .put("profiles", profiles).put("network", NetworkSettings.read(context))
                    .put("settings", args.getString("settings"))
                save(context.contentResolver, uri, password, data)
                invoke.resolve(JSObject().put("count", profiles.getJSONArray("profiles").length()))
            } else {
                if (stats().getString("phase") !in setOf("stopped", "error")) {
                    throw ProxyError("请先断开代理再恢复。")
                }
                invoke.resolve(preview(context.contentResolver, uri, password))
            }
        }
    }

    private fun save(resolver: ContentResolver, uri: Uri, password: String, data: JSONObject) {
        val plain = data.toString().toByteArray()
        val encrypted = try {
            if (plain.size > BackupCodec.MAX_PAYLOAD) throw ProxyError("备份超过 16 MB，请减少配置后重试。")
            BackupCodec.encode(plain, password)
        } finally {
            plain.fill(0)
        }
        try {
            val file = resolver.openOutputStream(uri, "wt") ?: throw IOException()
            file.use { it.write(encrypted) }
        } catch (_: Exception) {
            throw ProxyError("无法写入备份，请检查文件权限和可用空间。")
        }
    }

    private fun preview(resolver: ContentResolver, uri: Uri, password: String): JSObject {
        val plain = try {
            val file = resolver.openInputStream(uri) ?: throw IOException()
            file.use { BackupCodec.decode(it, password) }
        } catch (_: IOException) {
            throw ProxyError("无法读取备份，请检查文件权限。")
        } catch (_: Exception) {
            throw ProxyError("密码不正确，或备份文件已损坏、版本不受支持。")
        }
        val doc = try {
            JSONObject(plain.toString(Charsets.UTF_8))
        } finally {
            plain.fill(0)
        }
        val profiles = doc.getJSONObject("profiles")
        val count = profiles.getJSONArray("profiles").length()
        val network = NetworkSettings.validate(doc.getJSONObject("network"))
        val token = UUID.randomUUID().toString()
        val settings = doc.get("settings") as String
        val createdAt = doc.getLong("createdAt")
        require(settings.length <= 4096 && createdAt > 0)
        // No persistent grants, decrypted temp files or second reads from a
        // possibly changing provider. JS receives only non-secret UI settings.
        synchronized(this) {
            pending = Preview(token, SystemClock.elapsedRealtime() + TTL, profiles, network)
        }
        Handler(Looper.getMainLooper()).postDelayed({ take(token) }, TTL)
        return JSObject().put("token", token).put("count", count)
            .put("settings", settings).put("createdAt", createdAt)
    }

    @Synchronized
    private fun take(token: String): Preview? {
        val item = pending?.takeIf { it.token == token } ?: return null
        pending = null
        return item.takeIf { SystemClock.elapsedRealtime() < it.expiry }
    }

    fun finish(context: Context, invoke: Invoke) = ProxyRuntime.execute(context, invoke) {
        val args = invoke.getArgs()
        val item = take(args.getString("token"))
        if (args.getBoolean("confirm")) {
            if (item == null) throw ProxyError("备份预览已过期，请重新选择文件。")
            // The proxy may have started after the picker returned. Recheck on
            // its own queue, then switch the index only after all YAML validates.
            editProfile {
                try {
                    restore(item.profiles, item.network) { commit ->
                        NetworkSettings.replaceForRestore(context, item.network, commit)
                    }
                } catch (_: Exception) {
                    throw ProxyError("恢复失败，已保留原配置。请检查备份内容与可用空间。")
                }
            }
        }
        invoke.resolve(JSObject())
    }
}
