/* The engine as the iOS module sees it. Android uses the JNI functions in src/android.rs instead.
 *
 * Strings are NUL-terminated UTF-8. Every char * this library returns is freed with tnt_string_free.
 * A function with an `error` argument returns NULL on failure and stores the reason there.
 * No call here may run on the main thread, except push, stop and the free functions. */
#ifndef TNT_CORE_H
#define TNT_CORE_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct tnt_engine tnt_engine;
typedef struct tnt_conversation tnt_conversation;

/* models: the folder with the model files. Reads nothing yet. NULL if the path is not UTF-8.
 * Open one for the whole life of the app. There is no close. */
tnt_engine *tnt_engine_open(const char *models);

/* Languages are "en", "tr", "fa" and "ar". Loads what the pair needs, frees the rest. NULL: ready. Else the reason. */
char *tnt_engine_prepare(const tnt_engine *engine, const char *red, const char *blue);
char *tnt_engine_translate(const tnt_engine *engine, const char *text, const char *from, const char *to,
                           char **error);

/* Prepares the pair and starts a conversation that waits for audio. */
tnt_conversation *tnt_engine_listen(const tnt_engine *engine, const char *red, const char *blue, char **error);
/* 16 kHz mono in [-1, 1]. Only copies. */
void tnt_conversation_push(const tnt_conversation *conversation, const float *audio, size_t count);
/* reason: "user", "interrupted" or "failed". The first one counts. */
void tnt_conversation_stop(const tnt_conversation *conversation, const char *reason);
/* Waits for the next event, a JSON object as in TntEngine.types.ts. NULL after "stopped". */
char *tnt_conversation_next(const tnt_conversation *conversation);
/* Only when no other call on this conversation is running. */
void tnt_conversation_close(tnt_conversation *conversation);

void tnt_string_free(char *string);

#ifdef __cplusplus
}
#endif
#endif
