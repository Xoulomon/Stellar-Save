//! Entry-point level boundary tests for group-parameter validation (issue #2256).
//!
//! These drive `create_group` through the public client to prove that the
//! absolute protocol bounds and the zero-value rejections are enforced on the
//! real entry-point, complementing the pure-function unit tests in
//! `validation.rs`.

#![cfg(test)]

use crate::constants::{DEFAULT_MAX_CONTRIBUTION, DEFAULT_MAX_CYCLE_DURATION, MAX_MEMBERS};
use crate::error::StellarSaveError;
use crate::payout::PayoutOrder;
use crate::test_utils::{setup, store_contract_config};
use soroban_sdk::{testutils::Address as _, Address};

/// Zero / negative amounts, zero cycle lengths and out-of-range member counts
/// are rejected on the no-config (absolute bounds) path.
#[test]
fn create_group_rejects_zero_and_out_of_range_values() {
    let (env, client, token, _sac) = setup();
    env.mock_all_auths();
    let creator = Address::generate(&env);

    // amount = 0
    assert_eq!(
        client.try_create_group(
            &creator,
            &0,
            &86_400u64,
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidAmount))
    );

    // cycle length = 0
    assert_eq!(
        client.try_create_group(
            &creator,
            &100_000,
            &0u64,
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidState))
    );

    // max_members = 0
    assert_eq!(
        client.try_create_group(
            &creator,
            &100_000,
            &86_400u64,
            &0u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidState))
    );

    // max_members = 1 (< MIN_GROUP_MEMBERS)
    assert_eq!(
        client.try_create_group(
            &creator,
            &100_000,
            &86_400u64,
            &1u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidState))
    );

    // max_members above the protocol cap
    assert_eq!(
        client.try_create_group(
            &creator,
            &100_000,
            &86_400u64,
            &(MAX_MEMBERS + 1),
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::MaxMembersExceeded))
    );
}

/// Values above the absolute protocol caps are rejected.
#[test]
fn create_group_rejects_values_above_absolute_caps() {
    let (env, client, token, _sac) = setup();
    env.mock_all_auths();
    let creator = Address::generate(&env);

    // amount above cap (kept on the rounding grid so it stays > cap)
    assert_eq!(
        client.try_create_group(
            &creator,
            &(DEFAULT_MAX_CONTRIBUTION + 1_000_000),
            &86_400u64,
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidAmount))
    );

    // cycle length above cap
    assert_eq!(
        client.try_create_group(
            &creator,
            &100_000,
            &(DEFAULT_MAX_CYCLE_DURATION + 1),
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidState))
    );
}

/// Boundary-valid parameters succeed.
#[test]
fn create_group_accepts_boundary_valid_values() {
    let (env, client, token, _sac) = setup();
    env.mock_all_auths();
    let creator = Address::generate(&env);

    // Smallest valid size (MIN_GROUP_MEMBERS) with a positive amount/cycle.
    let result = client.try_create_group(
        &creator,
        &100_000,
        &1u64,
        &2u32,
        &token,
        &0u64,
        &PayoutOrder::Sequential,
    );
    assert!(result.is_ok(), "expected create_group to succeed: {result:?}");
}

/// When a `ContractConfig` is stored, its bounds are enforced instead.
#[test]
fn create_group_respects_stored_config_bounds() {
    let (env, client, token, _sac) = setup();
    env.mock_all_auths();
    let creator = Address::generate(&env);
    let admin = Address::generate(&env);

    // Permissive config: amount ∈ [1e6, 1e12], cycle ∈ [86_400, 2_592_000].
    let contract_id = client.address.clone();
    env.as_contract(&contract_id, || store_contract_config(&env, &admin));

    // Amount below config.min_contribution → ContributionTooLow
    assert_eq!(
        client.try_create_group(
            &creator,
            &100_000,
            &86_400u64,
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::ContributionTooLow))
    );

    // Cycle below config.min_cycle_duration → InvalidState
    assert_eq!(
        client.try_create_group(
            &creator,
            &1_000_000,
            &1u64,
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::InvalidState))
    );
}
