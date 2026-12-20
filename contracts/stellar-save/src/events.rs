// This file intentionally delegates to the directory-based module.
// All content lives in events/mod.rs (issue #2249 — module boundary cleanup).
// Rust requires exactly one of `events.rs` or `events/mod.rs` to exist as the
// module root; this file is kept as an empty stub so that existing tooling that
// expects `src/events.rs` does not break. The actual module root is
// `src/events/mod.rs`, which Rust prefers when both exist in edition 2018+.
//
// If you see the compiler error "file for module `events` found at both
// `events.rs` and `events/mod.rs`", delete this file and use
// `src/events/mod.rs` as the sole entry-point.
