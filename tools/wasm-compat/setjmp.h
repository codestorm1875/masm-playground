#ifndef WASM_COMPAT_SETJMP_H
#define WASM_COMPAT_SETJMP_H
#include <stdlib.h>
typedef int jmp_buf[1];
#define setjmp(env) ((void)(env), 0)
#define longjmp(env, value) exit(value)
#endif
