// launchd starts this helper on demand. The only request is a Concord callback
// port and a one-use challenge key. No paths, shell commands or profiles.
#include <Security/Security.h>
#include <errno.h>
#include <fcntl.h>
#include <launch.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

#define TOOLS "/Library/PrivilegedHelperTools/com.liquidglassproxy.apple.tun"
#define CONCORD TOOLS "/concord"
#define SOCKET_PATH "/private/var/run/com.liquidglassproxy.apple.tun.sock"

static volatile sig_atomic_t stopping;

static void request_stop(int sig) {
    (void)sig;
    stopping = 1;
}

// Pin the signed adapter slices at build time. An identifier alone cannot
// authenticate an ad-hoc build. Bind the check to the kernel's peer token.
static bool authenticated(int fd) {
    audit_token_t token;
    socklen_t size = sizeof(token);
    if (getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &size) != 0 || size != sizeof(token))
        return false;
    CFDataRef data = CFDataCreate(NULL, (const UInt8 *)&token, sizeof(token));
    if (!data) return false;
    const void *key = kSecGuestAttributeAudit;
    const void *value = data;
    CFDictionaryRef attributes = CFDictionaryCreate(NULL, &key, &value, 1,
        &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CFRelease(data);
    if (!attributes) return false;
    SecCodeRef peer = NULL;
    OSStatus status = SecCodeCopyGuestWithAttributes(NULL, attributes, kSecCSDefaultFlags, &peer);
    CFRelease(attributes);
    if (status != errSecSuccess) return false;
    SecRequirementRef requirement = NULL;
    status = SecRequirementCreateWithString(CFSTR(CLIENT_REQUIREMENT), kSecCSDefaultFlags, &requirement);
    if (status == errSecSuccess) {
        status = SecCodeCheckValidity(peer, kSecCSStrictValidate, requirement);
        CFRelease(requirement);
    }
    CFRelease(peer);
    return status == errSecSuccess;
}

static void supervise(int fd, pid_t child) {
    int status;
    struct pollfd channel = { .fd = fd, .events = POLLIN };
    while (!stopping) {
        pid_t waited = waitpid(child, &status, WNOHANG);
        if (waited == child || (waited < 0 && errno != EINTR)) return;
        // A closed lease covers both disconnect and a crashed adapter.
        int count = poll(&channel, 1, 150);
        if (count > 0 || (count < 0 && errno != EINTR)) break;
    }
    kill(child, SIGTERM);
    for (int remaining = 60; remaining > 0; remaining--) {
        pid_t waited = waitpid(child, &status, WNOHANG);
        if (waited == child || (waited < 0 && errno != EINTR)) return;
        usleep(100000);
    }
    kill(child, SIGKILL);
    while (waitpid(child, &status, 0) < 0 && errno == EINTR) {}
}

static void serve(int fd) {
    uid_t uid;
    gid_t gid;
    struct stat console, socket_info;
    if (getpeereid(fd, &uid, &gid) != 0 || uid == 0 ||
        stat("/dev/console", &console) != 0 || console.st_uid != uid ||
        lstat(SOCKET_PATH, &socket_info) != 0 || !S_ISSOCK(socket_info.st_mode) ||
        socket_info.st_uid != uid || !authenticated(fd)) return;

    // version 1, 16-bit big-endian loopback port, ASCII nonce.
    unsigned char request[35];
    struct timeval timeout = { .tv_sec = 3 };
    if (setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) != 0 ||
        recv(fd, request, sizeof(request), MSG_WAITALL) != sizeof(request) || request[0] != 1) return;
    unsigned port = (request[1] << 8) | request[2];
    if (port < 1024) return;
    char address[6];
    snprintf(address, sizeof(address), "%u", port);
    char token[33];
    memcpy(token, request + 3, 32);
    token[32] = '\0';
    if (strspn(token, "0123456789abcdef") != 32) return;
    token[32] = '\n';
    int input[2];
    if (pipe(input) < 0) return;
    if (write(input[1], token, sizeof(token)) != sizeof(token)) {
        close(input[0]);
        close(input[1]);
        return;
    }
    close(input[1]);

    pid_t child = fork();
    if (child == 0) {
        // Preserve Concord's elevated-caller file confinement with the
        // requesting user's real uid, never an unrestricted root identity.
        if (dup2(input[0], STDIN_FILENO) < 0 ||
            setgroups(0, NULL) != 0 || setgid(gid) != 0 || setreuid(uid, 0) != 0) _exit(1);
        if (input[0] != STDIN_FILENO) close(input[0]);
        char *const arguments[] = { CONCORD, address, NULL };
        char *const environment[] = { "PATH=/usr/bin:/bin:/usr/sbin:/sbin", NULL };
        execve(CONCORD, arguments, environment);
        _exit(1);
    }
    close(input[0]);
    if (child > 0) supervise(fd, child);
}

int main(void) {
    if (getuid() != 0 || geteuid() != 0) return EXIT_FAILURE;
    umask(077);
    struct sigaction handler = { .sa_handler = request_stop };
    sigemptyset(&handler.sa_mask);
    sigaction(SIGTERM, &handler, NULL);
    sigaction(SIGINT, &handler, NULL);
    signal(SIGPIPE, SIG_IGN);
    int *sockets = NULL;
    size_t count = 0;
    if (launch_activate_socket("Tunnel", &sockets, &count) != 0 || count != 1) return EXIT_FAILURE;
    struct pollfd listener = { .fd = sockets[0], .events = POLLIN };
    free(sockets);
    if (fcntl(listener.fd, F_SETFD, FD_CLOEXEC) != 0) return EXIT_FAILURE;
    // Only one system tunnel at a time. Idle services exit and leave the
    // listening descriptor with launchd for the next connection.
    while (!stopping && poll(&listener, 1, 30000) > 0) {
        int fd = accept(listener.fd, NULL, NULL);
        if (fd == -1) break;
        if (fcntl(fd, F_SETFD, FD_CLOEXEC) == 0 && fcntl(fd, F_SETFL, 0) == 0) serve(fd);
        close(fd);
    }
    close(listener.fd);
    return EXIT_SUCCESS;
}
