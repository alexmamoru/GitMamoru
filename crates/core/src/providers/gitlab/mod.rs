//! GitLab, GitLab.com and self-hosted instances (REST API v4). GitLab's
//! answers are read straight into the model; nothing outside this module
//! calls GitLab's API (GL-API-10).

pub mod accounts;
pub mod client;
pub mod issues;
pub mod merge_requests;
pub mod pipelines;
pub mod projects;
pub mod releases;
