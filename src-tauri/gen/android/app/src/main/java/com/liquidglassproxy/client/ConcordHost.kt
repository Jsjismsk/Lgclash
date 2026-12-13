package com.liquidglassproxy.client

import android.net.ConnectivityManager
import android.net.InetAddresses
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.annotation.Keep
import androidx.annotation.RequiresApi
import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

@Keep
internal object ConcordNative {
    init {
        System.loadLibrary("concord")
        System.loadLibrary("lgclash_concord_jni")
    }

    @JvmStatic external fun start(): Boolean
    @JvmStatic external fun open(receiver: ConcordReceiver): Long
    @JvmStatic external fun send(session: Long, data: ByteArray): Boolean
    @JvmStatic external fun close(session: Long)
    @JvmStatic external fun adopt(fd: Int): Long
    @JvmStatic external fun setPlatform(platform: ConcordPlatform?): Boolean
}

internal class ConcordRpcError(val method: String, val code: Int, val kind: String) :
    Exception("Concord rejected the request ($code)")

private class ConcordTransportError(message: String) : Exception(message)

@Keep
internal class ConcordPlatform(private val service: VpnService) {
    fun protect(fd: Int): Boolean = fd >= 0 && service.protect(fd)

    fun resolveUid(protocol: Int, source: String, target: String): Int {
        if (Build.VERSION.SDK_INT < 29 || (protocol != 6 && protocol != 17)) return -1
        val connectivity = service.getSystemService(ConnectivityManager::class.java) ?: return -1
        return try {
            connectivity.getConnectionOwnerUid(protocol, socketAddress(source), socketAddress(target))
        } catch (_: Exception) {
            -1
        }
    }

    fun resolvePackage(uid: Int): String =
        service.packageManager.getPackagesForUid(uid)?.singleOrNull().orEmpty()

    @RequiresApi(29)
    private fun socketAddress(value: String): InetSocketAddress {
        val colon = value.lastIndexOf(':')
        require(colon > 0)
        val host = value.substring(0, colon).removeSurrounding("[", "]")
        return InetSocketAddress(InetAddresses.parseNumericAddress(host), value.substring(colon + 1).toInt())
    }
}

@Keep
internal class ConcordReceiver {
    val messages = ArrayBlockingQueue<ByteArray>(8)
    val closed = AtomicBoolean()

    // Called directly on a Concord thread. Parsing and app callbacks run on
    // the consumer thread, away from the packet and control paths.
    fun deliver(data: ByteArray): Boolean = !closed.get() && messages.offer(data)
}

private const val defaultConcordTimeoutMs = 45_000L

private class ConcordSession : Closeable {
    private val receiver = ConcordReceiver()
    private val id = ConcordNative.open(receiver)
    private var sequence = 0L

    init {
        if (id == 0L) throw ConcordTransportError("无法打开 Concord 会话。")
    }

    fun hello() {
        val protocol = JSONObject().put("min", 1).put("max", 1)
        val client = JSONObject().put("name", "Lgclash").put("version", BuildConfig.VERSION_NAME)
        call("core.hello", JSONObject().put("protocol", protocol).put("client", client))
    }

    fun call(method: String, params: JSONObject, timeoutMs: Long = defaultConcordTimeoutMs): Any? {
        val request = ++sequence
        send(message(method, params).put("id", request))
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        while (true) {
            val remaining = deadline - System.nanoTime()
            if (remaining <= 0L) throw ConcordTransportError("Concord 响应超时。")
            val response = receive(remaining) ?: throw ConcordTransportError("Concord 响应超时。")
            if (response.optLong("id", -1L) != request) continue
            val error = response.optJSONObject("error")
            if (error != null) {
                val kind = error.optJSONObject("data")?.optString("kind").orEmpty()
                throw ConcordRpcError(method, error.optInt("code"), kind)
            }
            return response.opt("result")?.takeUnless { it == JSONObject.NULL }
        }
    }

    fun notify(method: String, params: JSONObject) = send(message(method, params))

    fun receive(waitNanos: Long): JSONObject? {
        val data = receiver.messages.poll(waitNanos, TimeUnit.NANOSECONDS) ?: return null
        return JSONObject(data.toString(Charsets.UTF_8))
    }

    private fun message(method: String, params: JSONObject) =
        JSONObject().put("jsonrpc", "2.0").put("method", method).put("params", params)

    private fun send(envelope: JSONObject) {
        if (receiver.closed.get() || !ConcordNative.send(id, envelope.toString().toByteArray(Charsets.UTF_8))) {
            throw ConcordTransportError("Concord 会话已关闭。")
        }
    }

    override fun close() {
        if (receiver.closed.compareAndSet(false, true)) {
            ConcordNative.close(id)
            receiver.messages.clear()
        }
    }
}

// Unary commands share a serialized session. Profile inspection uses
// Concord's read-only validation APIs in that session.
internal object ConcordHost {
    private var initializedHome: File? = null
    private var control: ConcordSession? = null

    @Synchronized
    fun initialize(home: File) {
        val directory = home.canonicalFile
        val previous = initializedHome
        if (previous != null) {
            check(previous == directory) { "Concord 配置目录已初始化。" }
            return
        }
        check(directory.isDirectory || directory.mkdirs()) { "Concord 配置目录不可用。" }
        check(ConcordNative.start()) { "无法启动 Concord。" }
        val session = open()
        try {
            session.call("core.init", JSONObject().put("home", directory.path).put("sdkInt", Build.VERSION.SDK_INT))
        } catch (error: Exception) {
            session.close()
            throw error
        }
        initializedHome = directory
        control = session
    }

    fun request(
        method: String,
        params: JSONObject = JSONObject(),
        timeoutMs: Long = defaultConcordTimeoutMs
    ): JSONObject = requestValue(method, params, timeoutMs) as? JSONObject
        ?: throw ConcordTransportError("Concord 返回了无效的结果。")

    @Synchronized
    fun requestValue(
        method: String,
        params: JSONObject = JSONObject(),
        timeoutMs: Long = defaultConcordTimeoutMs
    ): Any? {
        check(initializedHome != null) { "Concord 尚未初始化。" }
        val session = control ?: open().also { control = it }
        return try {
            session.call(method, params, timeoutMs)
        } catch (error: ConcordRpcError) {
            throw error
        } catch (error: Exception) {
            control = null
            session.close()
            throw error
        }
    }

    @Synchronized
    fun setVpnService(service: VpnService?) {
        if (initializedHome == null && service == null) return
        check(ConcordNative.setPlatform(service?.let(::ConcordPlatform))) { "无法绑定 Concord VPN 服务。" }
    }

    // The original descriptor remains with VpnService. Concord owns the
    // duplicate and tun.stop releases any pending inherited handles.
    fun adoptTun(fd: ParcelFileDescriptor): Long {
        val duplicate = ParcelFileDescriptor.dup(fd.fileDescriptor).detachFd()
        val handle = ConcordNative.adopt(duplicate)
        check(handle > 0L) { "无法把 VPN 接口交给 Concord。" }
        return handle
    }

    fun watch(
        method: String,
        params: JSONObject = JSONObject(),
        onEvent: (JSONObject) -> Unit
    ): Closeable {
        synchronized(this) {
            check(initializedHome != null) { "Concord 尚未初始化。" }
        }
        val session = open()
        val options = JSONObject(params.toString()).put("credit", 1)
        fun subscribe(): JSONObject = session.call(method, options) as? JSONObject
            ?: throw ConcordTransportError("Concord 无法打开事件流。")

        val first = try {
            subscribe()
        } catch (error: Exception) {
            session.close()
            throw error
        }
        val closed = AtomicBoolean()
        val thread = Thread({
            try {
                var state = first
                while (!closed.get()) {
                    val sub = state.getLong("sub")
                    state.optJSONObject("snapshot")?.takeIf { it.length() != 0 }?.let(onEvent)
                    while (!closed.get()) {
                        val notice = session.receive(TimeUnit.SECONDS.toNanos(10)) ?: continue
                        if (notice.optString("method") != "\$/event") continue
                        val batch = notice.optJSONObject("params") ?: continue
                        if (batch.optLong("sub", -1L) != sub) continue
                        if (batch.optBoolean("resync")) break
                        val data = batch.optJSONArray("data")
                        if (data != null) {
                            for (i in 0 until data.length()) {
                                if (closed.get()) break
                                data.optJSONObject(i)?.let(onEvent)
                            }
                        }
                        if (!closed.get()) {
                            session.notify("\$/credit", JSONObject().put("sub", sub).put("n", 1))
                        }
                    }
                    if (!closed.get()) state = subscribe()
                }
            } catch (_: Exception) {
                // Closing the stream also interrupts a blocked receive.
            } finally {
                closed.set(true)
                session.close()
            }
        }, "Concord-$method").apply { isDaemon = true }
        thread.start()
        return Closeable {
            if (closed.compareAndSet(false, true)) {
                session.close()
                thread.interrupt()
            }
        }
    }

    private fun open(): ConcordSession {
        val session = ConcordSession()
        try {
            session.hello()
            return session
        } catch (error: Exception) {
            session.close()
            throw error
        }
    }
}
