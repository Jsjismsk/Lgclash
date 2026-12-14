#include <errno.h>
#include <fcntl.h>
#include <libproc.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/proc_info.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static volatile sig_atomic_t stopping = 0;

static void request_stop(int sig) {
    (void)sig;
    stopping = 1;
}

static bool number(const char *text, long minimum, long maximum, long *value) {
    char *end = NULL;
    errno = 0;
    *value = strtol(text, &end, 10);
    return errno == 0 && end != text && *end == '\0' && *value >= minimum && *value <= maximum;
}

static bool parent_info(pid_t process, struct proc_bsdinfo *info) {
    return proc_pidinfo(process, PROC_PIDTBSDINFO, 0, info, sizeof(*info)) == sizeof(*info);
}

static bool same_parent(pid_t process, const struct proc_bsdinfo *original) {
    struct proc_bsdinfo current = {0};
    return parent_info(process, &current) &&
           current.pbi_start_tvsec == original->pbi_start_tvsec &&
           current.pbi_start_tvusec == original->pbi_start_tvusec &&
           current.pbi_ruid == original->pbi_ruid;
}

static int token_input(const char *path, uid_t owner) {
    int fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    struct stat info;
    if (fd < 0) return -1;
    if (fstat(fd, &info) != 0 || !S_ISREG(info.st_mode) || info.st_uid != owner ||
        (info.st_mode & 077) != 0 || info.st_size != 33) {
        close(fd);
        return -1;
    }
    return fd;
}

static void pause_briefly(void) {
    struct timespec interval = { .tv_sec = 0, .tv_nsec = 100000000 };
    nanosleep(&interval, NULL);
}

static int supervise(pid_t core, pid_t parent, const struct proc_bsdinfo *original) {
    int status = 0;
    for (;;) {
        pid_t waited = waitpid(core, &status, WNOHANG);
        if (waited == core) return WIFEXITED(status) ? WEXITSTATUS(status) : EXIT_FAILURE;
        if (waited < 0 && errno != EINTR) return EXIT_FAILURE;
        if (stopping || !same_parent(parent, original)) break;
        pause_briefly();
    }

    kill(core, SIGTERM);
    for (int remaining = 60; remaining > 0; remaining--) {
        pid_t waited = waitpid(core, &status, WNOHANG);
        if (waited == core || (waited < 0 && errno != EINTR)) return EXIT_SUCCESS;
        pause_briefly();
    }
    kill(core, SIGKILL);
    while (waitpid(core, &status, 0) < 0 && errno == EINTR) {}
    return EXIT_FAILURE;
}

int main(int argc, char **argv) {
    long parent = 0, uid = 0, gid = 0, port = 0;
    if (argc != 7 || getuid() != 0 || geteuid() != 0 || argv[1][0] != '/' || argv[2][0] != '/' ||
        !number(argv[3], 2, 2147483647L, &parent) ||
        !number(argv[4], 1, 4294967295L, &uid) ||
        !number(argv[5], 0, 4294967295L, &gid) ||
        !number(argv[6], 1024, 65535, &port)) {
        return EXIT_FAILURE;
    }

    struct proc_bsdinfo original = {0};
    if (!parent_info((pid_t)parent, &original) ||
        original.pbi_ruid != (uid_t)uid || original.pbi_rgid != (gid_t)gid) {
        return EXIT_FAILURE;
    }

    int fd = token_input(argv[2], (uid_t)uid);
    if (fd < 0) return EXIT_FAILURE;

    struct sigaction handler = {0};
    handler.sa_handler = request_stop;
    sigemptyset(&handler.sa_mask);
    sigaction(SIGTERM, &handler, NULL);
    sigaction(SIGINT, &handler, NULL);
    sigaction(SIGHUP, &handler, NULL);

    pid_t core = fork();
    if (core < 0) {
        close(fd);
        return EXIT_FAILURE;
    }
    if (core == 0) {
        // The real user ID keeps Concord inside its elevated caller scope;
        // the effective ID lets it create utun and configure its routes.
        if (dup2(fd, STDIN_FILENO) < 0 ||
            setgroups(0, NULL) != 0 || setgid((gid_t)gid) != 0 ||
            setreuid((uid_t)uid, 0) != 0) {
            _exit(EXIT_FAILURE);
        }
        if (fd != STDIN_FILENO) close(fd);
        char *const arguments[] = { argv[1], argv[6], NULL };
        char *const environment[] = { "PATH=/usr/bin:/bin", NULL };
        execve(argv[1], arguments, environment);
        _exit(EXIT_FAILURE);
    }

    close(fd);
    return supervise(core, (pid_t)parent, &original);
}
