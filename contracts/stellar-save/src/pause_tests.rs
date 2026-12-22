//! Entry-point level tests for the contract-wide emergency pause (issue #2257).
//!
//! These complement the unit tests in `pause.rs` by exercising the public
//! `#[contractimpl]` surface. Once an admin pauses the contract:
//!
//! * every representative mutating entry-point must short-circuit with
//!   [`StellarSaveError::ContractPaused`], before any other validation;
//! * read-only queries must keep working; and
//! * `unpause_contract` must restore normal operation.
//!
//! Group-level pause (`pause_group` / `unpause_group`) is a separate mechanism
//! and is intentionally not covered here.

#![cfg(test)]

use crate::error::StellarSaveError;
use crate::payout::PayoutOrder;
use crate::test_utils::{create_string, setup, store_contract_config};
use soroban_sdk::{testutils::Address as _, Address, Bytes};

/// Pausing the contract rejects every representative mutating entry-point.
#[test]
fn paused_contract_rejects_mutating_entry_points() {
    let (env, client, token, _sac) = setup();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let contract_id = client.address.clone();
    env.as_contract(&contract_id, || store_contract_config(&env, &admin));

    // Not paused to begin with.
    assert!(!client.is_contract_paused());

    client.pause_contract(&admin);
    assert!(client.is_contract_paused());

    let caller = Address::generate(&env);
    let member = Address::generate(&env);

    // The pause guard is the first statement in each entry-point, so the
    // arguments below deliberately need not be otherwise valid.
    assert_eq!(
        client.try_create_group(
            &caller,
            &10_000_000,
            &86_400u64,
            &3u32,
            &token,
            &0u64,
            &PayoutOrder::Sequential,
        ),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_update_group(&1u64, &10_000_000, &86_400u64, &3u32),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_update_group_metadata(
            &1u64,
            &caller,
            &create_string(&env, "name"),
            &create_string(&env, "desc"),
            &create_string(&env, "img"),
        ),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_vote_dissolve(&1u64, &caller),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_set_contribution_proof_required(&1u64, &true),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_verify_contribution_proof(&1u64, &member, &0u32, &Bytes::new(&env)),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_propose_contribution_change(&1u64, &20_000_000),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_apply_penalty(&1u64, &member, &0u32),
        Err(Ok(StellarSaveError::ContractPaused))
    );
    assert_eq!(
        client.try_recover_penalty(&1u64, &member, &0u32, &0i128),
        Err(Ok(StellarSaveError::ContractPaused))
    );

    // Read-only queries are unaffected by the pause.
    assert!(client.is_contract_paused());
}

/// `unpause_contract` restores normal operation.
#[test]
fn unpause_restores_mutating_operations() {
    let (env, client, token, _sac) = setup();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let contract_id = client.address.clone();
    env.as_contract(&contract_id, || store_contract_config(&env, &admin));

    client.pause_contract(&admin);
    assert!(client.is_contract_paused());

    client.unpause_contract(&admin);
    assert!(!client.is_contract_paused());

    // With the pause lifted, `create_group` passes the pause guard and (given
    // the seeded, permissive config) succeeds with a fresh group id.
    let creator = Address::generate(&env);
    let result = client.try_create_group(
        &creator,
        &10_000_000,
        &86_400u64,
        &3u32,
        &token,
        &0u64,
        &PayoutOrder::Sequential,
    );
    assert!(result.is_ok(), "expected create_group to succeed: {result:?}");
}

/// Only the configured admin may pause or unpause the contract.
#[test]
fn pause_is_admin_gated() {
    let (env, client, _token, _sac) = setup();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let intruder = Address::generate(&env);
    let contract_id = client.address.clone();
    env.as_contract(&contract_id, || store_contract_config(&env, &admin));

    assert_eq!(
        client.try_pause_contract(&intruder),
        Err(Ok(StellarSaveError::Unauthorized))
    );
    assert!(!client.is_contract_paused());
}

/// Pausing / unpausing twice is idempotent and never errors.
#[test]
fn pause_and_unpause_are_idempotent() {
    let (env, client, _token, _sac) = setup();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let contract_id = client.address.clone();
    env.as_contract(&contract_id, || store_contract_config(&env, &admin));

    client.pause_contract(&admin);
    client.pause_contract(&admin);
    assert!(client.is_contract_paused());

    client.unpause_contract(&admin);
    client.unpause_contract(&admin);
    assert!(!client.is_contract_paused());
}
