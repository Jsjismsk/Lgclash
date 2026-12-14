#ifndef LGCLASH_CONCORD_HOST_H
#define LGCLASH_CONCORD_HOST_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
  void *context;
  bool (*protect)(void *context, int32_t fd);
  int32_t (*resolve_uid)(void *context, int32_t protocol, const char *source, const char *target);
  size_t (*resolve_package)(void *context, int32_t uid, uint8_t *buffer, size_t capacity);
  void (*release)(void *context);
} ConcordPlatformHost;

int32_t concord_start(void (*on_thread_start)(void *), void *context);
int32_t concord_set_platform_host(const ConcordPlatformHost *host);
uint64_t concord_open_callback(bool (*deliver)(void *, const uint8_t *, size_t),
                               void *context, void (*release)(void *));
int32_t concord_send(uint64_t session, const uint8_t *message, size_t length);
void concord_close(uint64_t session);
uint64_t concord_adopt_fd(int32_t fd);
#endif
