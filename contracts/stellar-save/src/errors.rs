//! Backward-compatibility re-export shim.
//!
//! All types previously defined here have been consolidated into
//! [`crate::error`] as part of issue #2246 (consolidate duplicate error
//! enums into a shared module).  This module is kept so that existing code
//! importing `crate::errors::ContractError` or `crate::errors::ErrorCategory`
//! continues to compile without changes.
//!
//! **New code should import directly from `crate::error`.**

pub use crate::error::{
    ContractError, ContractResult, ErrorCategory, ErrorRecoveryStrategy, StellarSaveError,
};
