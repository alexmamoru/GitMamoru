//! GitMamoru application core.
//!
//! This crate holds all application logic and has no dependency on Tauri, so it
//! builds and tests without a webview. See `ARCHITECTURE.md` for the module map
//! and the dependency rules between modules.

pub mod app;
pub mod browsers;
pub mod error;
pub mod folders;
pub mod git;
pub mod identity;
pub mod locales;
pub mod platform;
pub mod providers;
pub mod security;
pub mod store;
pub mod tasks;
pub mod updates;
pub mod writer;
