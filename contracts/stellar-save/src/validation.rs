//! Centralized validation for savings-group parameters.

use crate::constants::{
    DEFAULT_MAX_CONTRIBUTION, DEFAULT_MAX_CYCLE_DURATION, MAX_GROUP_GRACE_PERIOD_SECONDS,
    MAX_MEMBERS, MIN_GROUP_MEMBERS,
};
use crate::error::StellarSaveError;
use crate::types::ContractConfig;
use soroban_sdk::Vec;

pub fn validate_contribution_amount(amount: i128) -> Result<(), StellarSaveError> {
    if amount <= 0 {
        Err(StellarSaveError::InvalidAmount)
    } else {
        Ok(())
    }
}

pub fn validate_cycle_duration(duration: u64) -> Result<(), StellarSaveError> {
    if duration == 0 {
        Err(StellarSaveError::InvalidState)
    } else {
        Ok(())
    }
}

pub fn validate_member_bounds(
    min_members: u32,
    max_members: u32,
) -> Result<(), StellarSaveError> {
    if min_members < MIN_GROUP_MEMBERS
        || max_members < min_members
        || max_members > MAX_MEMBERS
    {
        Err(StellarSaveError::InvalidState)
    } else {
        Ok(())
    }
}

pub fn validate_grace_period(grace_period_seconds: u64) -> Result<(), StellarSaveError> {
    if grace_period_seconds > MAX_GROUP_GRACE_PERIOD_SECONDS {
        Err(StellarSaveError::InvalidState)
    } else {
        Ok(())
    }
}

pub fn validate_group_params(
    contribution_amount: i128,
    cycle_duration: u64,
    min_members: u32,
    max_members: u32,
    grace_period_seconds: u64,
) -> Result<(), StellarSaveError> {
    validate_contribution_amount(contribution_amount)?;
    validate_cycle_duration(cycle_duration)?;
    validate_member_bounds(min_members, max_members)?;
    validate_grace_period(grace_period_seconds)
}

/// Enforces the absolute protocol bounds for group parameters.
///
/// Used by `create_group` when no per-instance `ContractConfig` is stored yet,
/// so a group can never be created with parameters outside the values in
/// `crate::constants`. The bounds are:
///
/// * `contribution_amount` ∈ `(0, DEFAULT_MAX_CONTRIBUTION]`
/// * `cycle_duration`      ∈ `(0, DEFAULT_MAX_CYCLE_DURATION]`
/// * `max_members`         ∈ `[MIN_GROUP_MEMBERS, MAX_MEMBERS]`
/// * `grace_period_seconds` ∈ `[0, MAX_GROUP_GRACE_PERIOD_SECONDS]`
///
/// Zero values are rejected for the amount, cycle length and member count.
///
/// # Errors
/// * `StellarSaveError::InvalidAmount` – amount is `<= 0` or above the cap
/// * `StellarSaveError::InvalidState`  – cycle/size/grace period out of range
pub fn validate_group_params_absolute(
    contribution_amount: i128,
    cycle_duration: u64,
    max_members: u32,
    grace_period_seconds: u64,
) -> Result<(), StellarSaveError> {
    // Amount: reject zero/negative and anything above the protocol cap.
    validate_contribution_amount(contribution_amount)?;
    if contribution_amount > DEFAULT_MAX_CONTRIBUTION {
        return Err(StellarSaveError::InvalidAmount);
    }

    // Cycle length: reject zero and anything above the protocol cap.
    validate_cycle_duration(cycle_duration)?;
    if cycle_duration > DEFAULT_MAX_CYCLE_DURATION {
        return Err(StellarSaveError::InvalidState);
    }

    // Size: reject zero (and > MAX_MEMBERS) via the shared bounds check.
    validate_member_bounds(MIN_GROUP_MEMBERS, max_members)?;

    // Grace period: 0 is valid; anything above the cap is not.
    validate_grace_period(grace_period_seconds)
}

/// Rejects a list that contains a duplicate value.
///
/// Payout-position assignment must map every member to a distinct slot; a
/// duplicated position would leave two members sharing a payout turn. The list
/// is bounded by `MAX_MEMBERS` (20), so the O(n²) scan is cheap.
///
/// # Errors
/// * `StellarSaveError::InvalidState` – `positions` contains a duplicate
pub fn validate_unique_positions(positions: &Vec<u32>) -> Result<(), StellarSaveError> {
    let n = positions.len();
    for i in 0..n {
        let current = positions.get(i).unwrap();
        for j in (i + 1)..n {
            if current == positions.get(j).unwrap() {
                return Err(StellarSaveError::InvalidState);
            }
        }
    }
    Ok(())
}

pub fn validate_group_params_with_config(
    contribution_amount: i128,
    cycle_duration: u64,
    max_members: u32,
    grace_period_seconds: u64,
    config: &ContractConfig,
) -> Result<(), StellarSaveError> {
    if contribution_amount < config.min_contribution {
        return Err(StellarSaveError::ContributionTooLow);
    }
    if contribution_amount > config.max_contribution {
        return Err(StellarSaveError::ContributionTooHigh);
    }
    if max_members < config.min_members
        || max_members > config.max_members
        || cycle_duration < config.min_cycle_duration
        || cycle_duration > config.max_cycle_duration
    {
        return Err(StellarSaveError::InvalidState);
    }

    validate_group_params(
        contribution_amount,
        cycle_duration,
        config.min_members,
        max_members,
        grace_period_seconds,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::Env;

    #[test]
    fn contribution_amount_rejects_zero_and_negative() {
        assert_eq!(
            validate_contribution_amount(0),
            Err(StellarSaveError::InvalidAmount)
        );
        assert_eq!(
            validate_contribution_amount(-1),
            Err(StellarSaveError::InvalidAmount)
        );
        assert_eq!(validate_contribution_amount(1), Ok(()));
    }

    #[test]
    fn cycle_duration_rejects_zero() {
        assert_eq!(
            validate_cycle_duration(0),
            Err(StellarSaveError::InvalidState)
        );
        assert_eq!(validate_cycle_duration(1), Ok(()));
    }

    #[test]
    fn member_bounds_enforce_protocol_limits() {
        assert_eq!(validate_member_bounds(2, 2), Ok(()));
        assert_eq!(validate_member_bounds(2, MAX_MEMBERS), Ok(()));
        // min below floor
        assert_eq!(
            validate_member_bounds(1, 3),
            Err(StellarSaveError::InvalidState)
        );
        // max below min
        assert_eq!(
            validate_member_bounds(3, 2),
            Err(StellarSaveError::InvalidState)
        );
        // max above cap
        assert_eq!(
            validate_member_bounds(2, MAX_MEMBERS + 1),
            Err(StellarSaveError::InvalidState)
        );
    }

    #[test]
    fn grace_period_boundary() {
        assert_eq!(validate_grace_period(0), Ok(()));
        assert_eq!(validate_grace_period(MAX_GROUP_GRACE_PERIOD_SECONDS), Ok(()));
        assert_eq!(
            validate_grace_period(MAX_GROUP_GRACE_PERIOD_SECONDS + 1),
            Err(StellarSaveError::InvalidState)
        );
    }

    #[test]
    fn absolute_bounds_reject_too_small_and_too_large() {
        // Amount = 0 → rejected
        assert_eq!(
            validate_group_params_absolute(0, 86_400, 3, 0),
            Err(StellarSaveError::InvalidAmount)
        );
        // Cycle = 0 → rejected
        assert_eq!(
            validate_group_params_absolute(1_000_000, 0, 3, 0),
            Err(StellarSaveError::InvalidState)
        );
        // Size = 0 → rejected
        assert_eq!(
            validate_group_params_absolute(1_000_000, 86_400, 0, 0),
            Err(StellarSaveError::InvalidState)
        );
        // Amount above cap
        assert_eq!(
            validate_group_params_absolute(DEFAULT_MAX_CONTRIBUTION + 1, 86_400, 3, 0),
            Err(StellarSaveError::InvalidAmount)
        );
        // Cycle above cap
        assert_eq!(
            validate_group_params_absolute(1_000_000, DEFAULT_MAX_CYCLE_DURATION + 1, 3, 0),
            Err(StellarSaveError::InvalidState)
        );
    }

    #[test]
    fn absolute_bounds_accept_valid_boundaries() {
        assert_eq!(
            validate_group_params_absolute(1, 1, MIN_GROUP_MEMBERS, 0),
            Ok(())
        );
        assert_eq!(
            validate_group_params_absolute(
                DEFAULT_MAX_CONTRIBUTION,
                DEFAULT_MAX_CYCLE_DURATION,
                MAX_MEMBERS,
                MAX_GROUP_GRACE_PERIOD_SECONDS,
            ),
            Ok(())
        );
    }

    #[test]
    fn unique_positions_rejects_duplicates() {
        let env = Env::default();

        let unique = {
            let mut v = Vec::new(&env);
            v.push_back(0);
            v.push_back(1);
            v.push_back(2);
            v
        };
        assert_eq!(validate_unique_positions(&unique), Ok(()));

        let duplicated = {
            let mut v = Vec::new(&env);
            v.push_back(0);
            v.push_back(1);
            v.push_back(1);
            v
        };
        assert_eq!(
            validate_unique_positions(&duplicated),
            Err(StellarSaveError::InvalidState)
        );
    }
}
