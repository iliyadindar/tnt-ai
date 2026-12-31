//! TNT's engine. [`Engine`] loads the models a language pair needs; [`Conversation`] listens to that pair until stopped.
//!
//! [`listener`] decides where a turn starts, ends and in which language it is, without threads or models of its own.
//! `ffi` (C, for iOS) and `android` (JNI) are thin layers over the same two types.

mod conversation;
mod cores;
mod ears;
mod engine;
mod event;
mod lang;
pub mod listener;
mod models;
mod translate;

#[cfg(target_os = "android")]
mod android;
#[cfg(not(target_os = "android"))]
mod ffi;

pub use conversation::{Conversation, Inbox, listen};
pub use engine::Engine;
pub use event::{Event, StopReason};
pub use lang::{Lang, Pair};
#[cfg(not(target_os = "android"))]
pub use models::Folder;
pub use models::ModelFiles;
