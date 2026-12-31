//! The C interface in include/tnt_core.h.

use std::ffi::{CStr, CString, c_char};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::ptr::null_mut;

use crate::conversation::Conversation;
use crate::engine::Engine;
use crate::event::StopReason;
use crate::lang::{Lang, Pair};
use crate::models::Folder;

/// Runs `body`, turning a panic into an error: it must not cross into Swift.
fn guarded<T>(body: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(body)).unwrap_or_else(|_| Err("the engine crashed".into()))
}

fn give(text: String) -> *mut c_char {
    CString::new(text.replace('\0', "")).expect("no NUL left").into_raw()
}

/// SAFETY: `text` is NULL or a NUL-terminated string that outlives the call.
unsafe fn read<'a>(text: *const c_char) -> Result<&'a str, String> {
    if text.is_null() {
        return Err("a string is NULL".into());
    }
    unsafe { CStr::from_ptr(text) }.to_str().map_err(|e| e.to_string())
}

/// SAFETY: as for `read`.
unsafe fn read_pair(red: *const c_char, blue: *const c_char) -> Result<Pair, String> {
    unsafe { Pair::new(read(red)?.parse()?, read(blue)?.parse()?) }
}

/// SAFETY: `error` is NULL or writable.
unsafe fn or_error<T>(result: Result<*mut T, String>, error: *mut *mut c_char) -> *mut T {
    result.unwrap_or_else(|reason| {
        if !error.is_null() {
            unsafe { *error = give(reason) };
        }
        null_mut()
    })
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_engine_open(models: *const c_char) -> *mut Engine {
    match unsafe { read(models) } {
        Ok(folder) => Box::into_raw(Box::new(Engine::new(Folder(folder.into())))),
        Err(_) => null_mut(),
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_engine_prepare(
    engine: &Engine,
    red: *const c_char,
    blue: *const c_char,
) -> *mut c_char {
    match guarded(|| engine.prepare(unsafe { read_pair(red, blue) }?)) {
        Ok(()) => null_mut(),
        Err(reason) => give(reason),
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_engine_translate(
    engine: &Engine,
    text: *const c_char,
    from: *const c_char,
    to: *const c_char,
    error: *mut *mut c_char,
) -> *mut c_char {
    let result = guarded(|| {
        let (text, from, to): (_, Lang, Lang) = unsafe { (read(text)?, read(from)?.parse()?, read(to)?.parse()?) };
        engine.translate(text, from, to).map(give)
    });
    unsafe { or_error(result, error) }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_engine_listen(
    engine: &Engine,
    red: *const c_char,
    blue: *const c_char,
    error: *mut *mut c_char,
) -> *mut Conversation {
    let result = guarded(|| Ok(Box::into_raw(Box::new(engine.listen(unsafe { read_pair(red, blue) }?)?))));
    unsafe { or_error(result, error) }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_conversation_push(conversation: &Conversation, audio: *const f32, count: usize) {
    if !audio.is_null() {
        conversation.push(unsafe { std::slice::from_raw_parts(audio, count) });
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_conversation_stop(conversation: &Conversation, reason: *const c_char) {
    let reason = unsafe { read(reason) }.and_then(str::parse);
    conversation.stop(reason.unwrap_or(StopReason::Failed));
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_conversation_next(conversation: &Conversation) -> *mut c_char {
    conversation.next_event().map_or(null_mut(), |event| give(event.to_json()))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_conversation_close(conversation: *mut Conversation) {
    if !conversation.is_null() {
        drop(unsafe { Box::from_raw(conversation) });
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn tnt_string_free(string: *mut c_char) {
    if !string.is_null() {
        drop(unsafe { CString::from_raw(string) });
    }
}
