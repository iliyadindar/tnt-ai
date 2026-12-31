//! fxtranslate: a Rust reimplementation of the Firefox Translations inference
//! engine, validated against the reference C++ engine.
//!
//! - [`trace`] reads the oracle produced by the C++ `TraceRecorder`.
//! - [`model`] reads the marian binary model, giving the logical int8 weights
//!   the packed trace can't.
//! - [`ops`] holds the CPU ops — float, structural, gather, batched matmul, and
//!   the shifted int8 affine.
//! - [`weights`] resolves model parameters; [`spm`] tokenizes; [`shortlist`]
//!   reads the lexical shortlist; [`engine`] runs the transformer and greedy decode.
//!
//! Trimmed copy of the `fxtranslate` 0.5.1 crate. Upstream's model discovery, download
//! and C++ kernel are removed; [`gemm`] is rewritten in Rust.

// Tolerance comparator, built only for `cargo test` so the ops unit tests can
// assert against it. The public comparison harness lives in `fxtranslate-oracle`.
#[cfg(test)]
mod compare;
pub mod engine;
pub mod gemm;
pub mod model;
pub mod ops;
pub mod segment;
pub mod shortlist;
pub mod spm;
pub mod trace;
pub mod weights;
