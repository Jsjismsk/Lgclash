package com.liquidglassproxy.client

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.os.ParcelFileDescriptor
import mobilecore.Mobilecore
import java.io.File
import java.io.RandomAccessFile

// Parsing a second profile changes Mihomo's global home and provider state.
// This non-exported provider has its own Go runtime and never starts a tunnel.
class ProfileValidationProvider : ContentProvider() {
    override fun onCreate() = true

    override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
        if (method != "validate" || arg == null || extras == null) return null
        @Suppress("DEPRECATION")
        val scratch = extras.getParcelable<ParcelFileDescriptor>("scratch") ?: return null
        return scratch.use {
            try {
                val home = File(arg)
                val yaml = File(home.parentFile, "config.yaml").readText()
                val options = ParcelFileDescriptor.AutoCloseInputStream(
                    ParcelFileDescriptor.dup(it.fileDescriptor)
                ).bufferedReader().use { reader -> reader.readText() }
                val groups = if (options.isEmpty()) Mobilecore.validate(yaml, arg)
                    else Mobilecore.validateNetwork(yaml, arg, options)
                ParcelFileDescriptor.AutoCloseOutputStream(
                    ParcelFileDescriptor.dup(it.fileDescriptor)
                ).use { output ->
                    output.channel.truncate(0).position(0)
                    output.write(groups.toByteArray())
                }
                Bundle.EMPTY
            } catch (_: Exception) {
                // Neither credentials nor parser errors belong in a Binder reply.
                null
            }
        }
    }

    override fun getType(uri: Uri): String? = null
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
                       selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
}

// Profiles and group lists can exceed Binder's transaction limit. Read the
// staged YAML in place, exchange the options and groups over an unlinked file.
internal fun validateWhileConnected(app: Context, home: File, options: String?): String {
    val scratch = File.createTempFile("validation-", ".tmp", app.cacheDir)
    return RandomAccessFile(scratch, "rw").use { file ->
        check(scratch.delete())
        if (options != null) file.write(options.toByteArray())
        file.seek(0)
        ParcelFileDescriptor.dup(file.fd).use { descriptor ->
            val extras = Bundle().apply { putParcelable("scratch", descriptor) }
            val uri = Uri.parse("content://${app.packageName}.validation")
            checkNotNull(app.contentResolver.call(uri, "validate", home.absolutePath, extras))
        }
        file.seek(0)
        ByteArray(file.length().toInt()).also(file::readFully).toString(Charsets.UTF_8)
    }
}
