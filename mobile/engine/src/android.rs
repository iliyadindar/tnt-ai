//! The JNI functions behind ai.tnt.engine.TntCore. A long is a pointer that Kotlin holds.

use std::ffi::{CString, c_char, c_int, c_void};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::ptr::null_mut;

use jni_sys::{JNIEnv, jfloatArray, jint, jlong, jobject, jstring};

use crate::conversation::Conversation;
use crate::engine::Engine;
use crate::event::StopReason;
use crate::lang::{Lang, Pair};
use crate::models::ModelFiles;

#[repr(C)]
struct AAssetManager([u8; 0]);
#[repr(C)]
struct AAsset([u8; 0]);

const AASSET_MODE_BUFFER: c_int = 3;

#[link(name = "android")]
unsafe extern "C" {
    fn AAssetManager_fromJava(env: *mut JNIEnv, manager: jobject) -> *mut AAssetManager;
    fn AAssetManager_open(manager: *mut AAssetManager, name: *const c_char, mode: c_int) -> *mut AAsset;
    fn AAsset_getBuffer(asset: *mut AAsset) -> *const c_void;
    fn AAsset_getLength64(asset: *mut AAsset) -> i64;
    fn AAsset_close(asset: *mut AAsset);
}

/// The model files inside the APK.
struct Assets(*mut AAssetManager);

// SAFETY: the NDK documents AAssetManager as usable from several threads at once.
unsafe impl Send for Assets {}
unsafe impl Sync for Assets {}

struct Asset {
    asset: *mut AAsset,
    bytes: *const u8,
    length: usize,
}

impl AsRef<[u8]> for Asset {
    fn as_ref(&self) -> &[u8] {
        // SAFETY: the buffer has this length and lives until AAsset_close.
        unsafe { std::slice::from_raw_parts(self.bytes, self.length) }
    }
}

impl Drop for Asset {
    fn drop(&mut self) {
        // SAFETY: opened in `Assets::open` and closed only here.
        unsafe { AAsset_close(self.asset) }
    }
}

impl ModelFiles for Assets {
    fn open(&self, name: &str) -> Result<Box<dyn AsRef<[u8]> + '_>, String> {
        let path = CString::new(name).map_err(|e| e.to_string())?;
        // SAFETY: `open` below keeps the Java manager, and with it this one, alive for good.
        let asset = unsafe { AAssetManager_open(self.0, path.as_ptr(), AASSET_MODE_BUFFER) };
        if asset.is_null() {
            return Err(format!("{name} is not in the app"));
        }
        // SAFETY: `asset` was just opened.
        let (bytes, length) = unsafe { (AAsset_getBuffer(asset), AAsset_getLength64(asset)) };
        if bytes.is_null() {
            // SAFETY: `asset` is open and not used after this.
            unsafe { AAsset_close(asset) };
            return Err(format!("{name} cannot be read"));
        }
        Ok(Box::new(Asset { asset, bytes: bytes.cast(), length: length as usize }))
    }
}

/// Calls a function of the JNI table. Every caller holds the `env` the VM gave its own thread.
macro_rules! jni {
    ($env:expr, $function:ident $(, $argument:expr)*) => {
        unsafe { ((**$env).$function.expect("every JNI version has it"))($env $(, $argument)*) }
    };
}

/// Runs `body` and throws what goes wrong as a RuntimeException. A panic must not cross into the VM.
fn throwing<T>(env: *mut JNIEnv, or: T, body: impl FnOnce() -> Result<T, String>) -> T {
    let result = catch_unwind(AssertUnwindSafe(body)).unwrap_or_else(|_| Err("the engine crashed".into()));
    result.unwrap_or_else(|reason| {
        // JNI wants its own flavour of UTF-8 here, which equals the usual one for ASCII.
        let reason: Vec<u8> = reason.bytes().filter(|b| b.is_ascii() && *b != 0).collect();
        let reason = CString::new(reason).expect("no NUL left");
        let class = jni!(env, FindClass, c"java/lang/RuntimeException".as_ptr());
        jni!(env, ThrowNew, class, reason.as_ptr());
        or
    })
}

fn read(env: *mut JNIEnv, text: jstring) -> Result<String, String> {
    let mut utf16 = vec![0; jni!(env, GetStringLength, text) as usize];
    jni!(env, GetStringRegion, text, 0, utf16.len() as jint, utf16.as_mut_ptr());
    String::from_utf16(&utf16).map_err(|e| e.to_string())
}

/// None becomes null.
fn give(env: *mut JNIEnv, text: Option<String>) -> jstring {
    let Some(text) = text else { return null_mut() };
    let utf16: Vec<u16> = text.encode_utf16().collect();
    jni!(env, NewString, utf16.as_ptr(), utf16.len() as jint)
}

fn read_pair(env: *mut JNIEnv, red: jstring, blue: jstring) -> Result<Pair, String> {
    Pair::new(read(env, red)?.parse()?, read(env, blue)?.parse()?)
}

/// SAFETY: `pointer` came from `Box::into_raw` in this file and Kotlin has not closed it.
unsafe fn borrow<'a, T>(pointer: jlong) -> &'a T {
    unsafe { &*(pointer as *const T) }
}

/// One engine serves the whole process, so it is never closed.
#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_open(env: *mut JNIEnv, _: jobject, assets: jobject) -> jlong {
    let kept = jni!(env, NewGlobalRef, assets);
    // SAFETY: `kept` is an android.content.res.AssetManager, by the Kotlin signature.
    let manager = unsafe { AAssetManager_fromJava(env, kept) };
    Box::into_raw(Box::new(Engine::new(Assets(manager)))) as jlong
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_prepare(
    env: *mut JNIEnv,
    _: jobject,
    engine: jlong,
    red: jstring,
    blue: jstring,
) {
    throwing(env, (), || unsafe { borrow::<Engine>(engine) }.prepare(read_pair(env, red, blue)?));
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_translate(
    env: *mut JNIEnv,
    _: jobject,
    engine: jlong,
    text: jstring,
    from: jstring,
    to: jstring,
) -> jstring {
    throwing(env, null_mut(), || {
        let (from, to): (Lang, Lang) = (read(env, from)?.parse()?, read(env, to)?.parse()?);
        let translation = unsafe { borrow::<Engine>(engine) }.translate(&read(env, text)?, from, to)?;
        Ok(give(env, Some(translation)))
    })
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_listen(
    env: *mut JNIEnv,
    _: jobject,
    engine: jlong,
    red: jstring,
    blue: jstring,
) -> jlong {
    throwing(env, 0, || {
        let conversation = unsafe { borrow::<Engine>(engine) }.listen(read_pair(env, red, blue)?)?;
        Ok(Box::into_raw(Box::new(conversation)) as jlong)
    })
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_push(
    env: *mut JNIEnv,
    _: jobject,
    conversation: jlong,
    audio: jfloatArray,
    count: jint,
) {
    let mut copy = vec![0.0; count as usize];
    jni!(env, GetFloatArrayRegion, audio, 0, count, copy.as_mut_ptr());
    unsafe { borrow::<Conversation>(conversation) }.push(&copy);
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_stop(
    env: *mut JNIEnv,
    _: jobject,
    conversation: jlong,
    reason: jstring,
) {
    throwing(env, (), || {
        let reason: StopReason = read(env, reason)?.parse()?;
        unsafe { borrow::<Conversation>(conversation) }.stop(reason);
        Ok(())
    });
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_next(env: *mut JNIEnv, _: jobject, conversation: jlong) -> jstring {
    let event = unsafe { borrow::<Conversation>(conversation) }.next_event();
    give(env, event.map(|event| event.to_json()))
}

#[unsafe(no_mangle)]
extern "system" fn Java_ai_tnt_engine_TntCore_close(_: *mut JNIEnv, _: jobject, conversation: jlong) {
    // SAFETY: Kotlin calls this once, after every other call on the conversation returned.
    drop(unsafe { Box::from_raw(conversation as *mut Conversation) });
}
