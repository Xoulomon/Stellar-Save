//! Group operations facade (issue #2249 — module boundary).
//!
//! This module is the single import point for the **group lifecycle** domain:
//! group data types, status transitions, and the repository layer for
//! persisting and loading groups.
//!
//! ## Responsibility boundary
//!
//! | Concern                         | Lives in                       |
//! |---------------------------------|--------------------------------|
//! | Group struct + status enum      | [`crate::group`]               |
//! | Group storage read/write        | [`crate::repository`]          |
//! | Group membership checks         | [`crate::auth`]                |
//! | Group contract entry-points     | [`crate::contract`]            |
//!
//! Call sites that need both data types and storage helpers can import from
//! this single facade instead of combining two `use` statements.

pub use crate::group::{Group, GroupStatus, TokenConfig, MAX_MEMBERS};
pub use crate::repository::GroupRepository;
