#include <jni.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// Android C ABI from the pinned bins/android and concord-ffi sources.
typedef struct {
    void *context;
    bool (*protect)(void *, int32_t);
    int32_t (*resolve_uid)(void *, int32_t, const char *, const char *);
    size_t (*resolve_package)(void *, int32_t, uint8_t *, size_t);
    void (*release)(void *);
} ConcordPlatformHost;

extern int32_t concord_start(void (*on_thread_start)(void *), void *context);
extern int32_t concord_set_platform_host(const ConcordPlatformHost *host);
extern uint64_t concord_open_callback(
    bool (*deliver)(void *, const uint8_t *, size_t), void *context, void (*release)(void *));
extern int32_t concord_send(uint64_t session, const uint8_t *message, size_t length);
extern void concord_close(uint64_t session);
extern uint64_t concord_adopt_fd(int32_t fd);

typedef struct {
    jobject object;
    jmethodID deliver;
    jmethodID protect;
    jmethodID uid;
    jmethodID package;
} Callback;

static JavaVM *vm;
static pthread_key_t attached_thread;

static void detach(void *java_vm) {
    JavaVM *thread_vm = java_vm;
    (*thread_vm)->DetachCurrentThread(thread_vm);
}

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *java_vm, void *reserved) {
    (void) reserved;
    if (pthread_key_create(&attached_thread, detach) != 0) return JNI_ERR;
    vm = java_vm;
    return JNI_VERSION_1_6;
}

static JNIEnv *environment(void) {
    JNIEnv *env = NULL;
    jint status = (*vm)->GetEnv(vm, (void **) &env, JNI_VERSION_1_6);
    if (status == JNI_OK) return env;
    if (status != JNI_EDETACHED || (*vm)->AttachCurrentThreadAsDaemon(vm, &env, NULL) != JNI_OK) {
        return NULL;
    }
    if (pthread_setspecific(attached_thread, vm) != 0) {
        (*vm)->DetachCurrentThread(vm);
        return NULL;
    }
    return env;
}

static void attach_worker(void *context) {
    (void) context;
    (void) environment();
}

static bool clear_exception(JNIEnv *env) {
    if (!(*env)->ExceptionCheck(env)) return false;
    // Error text may include a subscription URL or node secret.
    (*env)->ExceptionClear(env);
    return true;
}

static void release_callback(void *context) {
    Callback *callback = context;
    JNIEnv *env = environment();
    if (env != NULL) (*env)->DeleteGlobalRef(env, callback->object);
    free(callback);
}

static Callback *new_callback(JNIEnv *env, jobject object) {
    Callback *callback = calloc(1, sizeof *callback);
    if (callback == NULL) return NULL;
    callback->object = (*env)->NewGlobalRef(env, object);
    if (callback->object == NULL) {
        free(callback);
        return NULL;
    }
    return callback;
}

static bool deliver(void *context, const uint8_t *bytes, size_t length) {
    Callback *callback = context;
    JNIEnv *env = environment();
    if (env == NULL || length > INT32_MAX) return false;
    jbyteArray message = (*env)->NewByteArray(env, (jsize) length);
    if (message == NULL) {
        clear_exception(env);
        return false;
    }
    (*env)->SetByteArrayRegion(env, message, 0, (jsize) length, (const jbyte *) bytes);
    bool accepted = false;
    if (!clear_exception(env)) {
        accepted = (*env)->CallBooleanMethod(env, callback->object, callback->deliver, message);
    }
    bool failed = clear_exception(env);
    (*env)->DeleteLocalRef(env, message);
    return accepted && !failed;
}

static bool protect(void *context, int32_t fd) {
    Callback *callback = context;
    JNIEnv *env = environment();
    if (env == NULL) return false;
    bool protected = (*env)->CallBooleanMethod(env, callback->object, callback->protect, fd);
    return !clear_exception(env) && protected;
}

static int32_t resolve_uid(void *context, int32_t protocol, const char *source, const char *target) {
    Callback *callback = context;
    JNIEnv *env = environment();
    if (env == NULL || (*env)->PushLocalFrame(env, 2) != JNI_OK) {
        if (env != NULL) clear_exception(env);
        return -1;
    }
    jint uid = -1;
    jstring from = (*env)->NewStringUTF(env, source);
    if (from != NULL) {
        jstring to = (*env)->NewStringUTF(env, target);
        if (to != NULL) uid = (*env)->CallIntMethod(env, callback->object, callback->uid, protocol, from, to);
    }
    bool failed = clear_exception(env);
    (*env)->PopLocalFrame(env, NULL);
    return failed ? -1 : uid;
}

static size_t resolve_package(void *context, int32_t uid, uint8_t *buffer, size_t capacity) {
    Callback *callback = context;
    JNIEnv *env = environment();
    if (env == NULL) return 0;
    jstring name = (*env)->CallObjectMethod(env, callback->object, callback->package, uid);
    if (clear_exception(env) || name == NULL) return 0;
    const char *bytes = (*env)->GetStringUTFChars(env, name, NULL);
    size_t length = 0;
    if (bytes != NULL) {
        // Android package IDs contain ASCII only, so modified UTF-8 is byte-identical.
        length = strlen(bytes);
        if (length <= capacity) memcpy(buffer, bytes, length);
        (*env)->ReleaseStringUTFChars(env, name, bytes);
    }
    clear_exception(env);
    (*env)->DeleteLocalRef(env, name);
    return length;
}

JNIEXPORT jboolean JNICALL Java_com_liquidglassproxy_client_ConcordNative_start(
    JNIEnv *env, jclass type) {
    (void) env;
    (void) type;
    return concord_start(attach_worker, NULL) == 0;
}

JNIEXPORT jlong JNICALL Java_com_liquidglassproxy_client_ConcordNative_open(
    JNIEnv *env, jclass type, jobject listener) {
    (void) type;
    Callback *callback = new_callback(env, listener);
    if (callback == NULL) return 0;
    jclass listener_type = (*env)->GetObjectClass(env, listener);
    callback->deliver = (*env)->GetMethodID(env, listener_type, "deliver", "([B)Z");
    (*env)->DeleteLocalRef(env, listener_type);
    if (callback->deliver == NULL) {
        release_callback(callback);
        return 0;
    }
    return (jlong) concord_open_callback(deliver, callback, release_callback);
}

JNIEXPORT jboolean JNICALL Java_com_liquidglassproxy_client_ConcordNative_send(
    JNIEnv *env, jclass type, jlong session, jbyteArray data) {
    (void) type;
    jsize length = (*env)->GetArrayLength(env, data);
    jbyte *bytes = (*env)->GetByteArrayElements(env, data, NULL);
    if (bytes == NULL) return false;
    int32_t accepted = concord_send((uint64_t) session, (const uint8_t *) bytes, (size_t) length);
    (*env)->ReleaseByteArrayElements(env, data, bytes, JNI_ABORT);
    return accepted != 0;
}

JNIEXPORT void JNICALL Java_com_liquidglassproxy_client_ConcordNative_close(
    JNIEnv *env, jclass type, jlong session) {
    (void) env;
    (void) type;
    concord_close((uint64_t) session);
}

JNIEXPORT jlong JNICALL Java_com_liquidglassproxy_client_ConcordNative_adopt(
    JNIEnv *env, jclass type, jint fd) {
    (void) env;
    (void) type;
    return (jlong) concord_adopt_fd(fd);
}

JNIEXPORT jboolean JNICALL Java_com_liquidglassproxy_client_ConcordNative_setPlatform(
    JNIEnv *env, jclass type, jobject platform) {
    (void) type;
    if (platform == NULL) return concord_set_platform_host(NULL) == 0;
    Callback *callback = new_callback(env, platform);
    if (callback == NULL) return false;
    jclass platform_type = (*env)->GetObjectClass(env, platform);
    callback->protect = (*env)->GetMethodID(env, platform_type, "protect", "(I)Z");
    if (callback->protect != NULL) {
        callback->uid = (*env)->GetMethodID(
            env, platform_type, "resolveUid", "(ILjava/lang/String;Ljava/lang/String;)I");
    }
    if (callback->uid != NULL) {
        callback->package = (*env)->GetMethodID(env, platform_type, "resolvePackage", "(I)Ljava/lang/String;");
    }
    (*env)->DeleteLocalRef(env, platform_type);
    if (callback->package == NULL) {
        release_callback(callback);
        return false;
    }
    ConcordPlatformHost callbacks = {callback, protect, resolve_uid, resolve_package, release_callback};
    return concord_set_platform_host(&callbacks) == 0;
}
