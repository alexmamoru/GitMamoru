//! GitHub: github.com and GitHub Enterprise Server (REST API, PRV-5). GitHub's
//! answers are mapped into the shared model here; nothing outside this module
//! calls GitHub's API (GL-API-10).

pub mod accounts;
pub mod actions;
pub mod client;
pub mod issues;
pub mod projects;
pub mod pulls;
pub mod releases;
mod types;
