//! GitLab, GitLab.com and self-hosted instances (Phase 7). GitLab's own
//! vocabulary is kept here (merge requests, pipelines); nothing outside this
//! module calls the API (GL-API-10).

pub mod accounts;
pub mod client;
pub mod issues;
pub mod links;
pub mod merge_requests;
pub mod pipelines;
pub mod projects;
pub mod releases;
pub mod types;
