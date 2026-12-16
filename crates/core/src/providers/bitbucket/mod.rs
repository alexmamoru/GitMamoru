//! Bitbucket Cloud (REST API 2.0, PRV-6). Bitbucket's answers are mapped into
//! the shared model here; nothing outside this module calls Bitbucket's API
//! (GL-API-10). Bitbucket has no releases, no labels or assignees on pull
//! requests, and its issue tracker is off unless a repository turns it on.

pub mod accounts;
pub mod client;
pub mod issues;
pub mod pipelines;
pub mod projects;
pub mod pulls;
mod types;
