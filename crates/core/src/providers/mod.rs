//! Layer B: hosting providers. Only GitLab, GitLab.com and self-hosted
//! (ARCH-B1); local Git never depends on this module (ARCH-A2, GL-API-9).

pub mod gitlab;
