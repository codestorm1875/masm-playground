#ifndef WASM_COMPAT_MMAN_H
#define WASM_COMPAT_MMAN_H
#include <stdlib.h>
#define PROT_READ 1
#define PROT_WRITE 2
#define PROT_EXEC 4
#define MAP_PRIVATE 2
#define MAP_ANON 32
#define MAP_ANONYMOUS 32
#define MAP_FAILED ((void *)-1)
static inline void *wasm_mmap(size_t size) { void *p = calloc(1, size); return p ? p : MAP_FAILED; }
#define mmap(addr, size, prot, flags, fd, offset) wasm_mmap(size)
#define munmap(addr, size) (free(addr), 0)
#endif
