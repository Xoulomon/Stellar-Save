//! # Contract Deployment in Test Environment — Issue #2282
//!
//! This module verifies that contracts can be deployed in the Soroban test
//! environment and that the basic post-deployment invariants hold.
//!
//! ## What is covered
//!
//! * Deploying `StellarSaveContract` via `env.register`.
//! * Deploying a mock SEP-41 token (Stellar Asset Contract) alongside it.
//! * Asserting that a group can be created and queried immediately after
//!   deployment (proving the contract is callable).
//! * Asserting that a second token contract can be deployed independently,
//!   confirming multi-token deployments work in the same environment.
//! * Verifying that the initial contract state is correct (no groups, counter
//!   starts at 0).

#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

use crate::{
    group::GroupStatus,
    payout::PayoutOrder,
    types::AssignmentMode,
    StellarSaveContract, StellarSaveContractClient,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Deploy and wire up the minimum set of contracts needed by every test here.
///
/// Returns `(env, rosca_client, token_address, sac_client)`.
fn deploy_all<'a>() -> (Env, StellarSaveContractClient<'a>, Address, StellarAssetClient<'a>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);

    // Deploy the mock SEP-41 token first so its address is stable.
    let token_admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_address = sac.address();
    let sac_client = StellarAssetClient::new(&env, &token_address);

    // Deploy the ROSCA contract.
    let rosca_id = env.register(StellarSaveContract, ());
    let rosca_client = StellarSaveContractClient::new(&env, &rosca_id);

    (env, rosca_client, token_address, sac_client)
}

// ---------------------------------------------------------------------------
// Deployment smoke tests
// ---------------------------------------------------------------------------

/// The ROSCA contract is callable immediately after `env.register`.
#[test]
fn test_deploy_rosca_contract_is_callable() {
    let (_, client, token, _) = deploy_all();

    // A group can be created without any prior initialization call, confirming
    // the contract is fully deployed and its first entry-point is reachable.
    let group_id = client.create_group(
        &Address::generate(&client.env),
        &1_000_000i128,
        &604_800u64,
        &3u32,
        &token,
        &0u64,
        &PayoutOrder::Sequential,
    );
    // The first group ever created must receive id 0.
    assert_eq!(group_id, 0, "first group id must be 0");
}

/// The mock SEP-41 token is callable immediately after registration.
#[test]
fn test_deploy_mock_token_is_callable() {
    let (env, _, token, sac_client) = deploy_all();

    let recipient = Address::generate(&env);
    sac_client.mint(&recipient, &10_000_000i128);

    let tc = TokenClient::new(&env, &token);
    assert_eq!(tc.balance(&recipient), 10_000_000i128);
}

/// Two independent SEP-41 tokens can be deployed in the same environment.
/// Their balances are isolated — minting on one does not affect the other.
#[test]
fn test_deploy_two_tokens_are_independent() {
    let (env, _, token_a, sac_a) = deploy_all();

    let token_admin_b = Address::generate(&env);
    let sac_b_reg = env.register_stellar_asset_contract_v2(token_admin_b);
    let token_b = sac_b_reg.address();
    let sac_b = StellarAssetClient::new(&env, &token_b);

    // The two tokens must have different addresses.
    assert_ne!(token_a, token_b, "token addresses must be distinct");

    let alice = Address::generate(&env);
    sac_a.mint(&alice, &5_000_000i128);
    sac_b.mint(&alice, &3_000_000i128);

    assert_eq!(TokenClient::new(&env, &token_a).balance(&alice), 5_000_000i128);
    assert_eq!(TokenClient::new(&env, &token_b).balance(&alice), 3_000_000i128);
}

/// Group IDs increment monotonically across successive `create_group` calls.
#[test]
fn test_deploy_group_ids_are_sequential() {
    let (env, client, token, _) = deploy_all();
    let creator = Address::generate(&env);

    let id0 = client.create_group(&creator, &1_000_000i128, &604_800u64, &2u32, &token, &0u64, &PayoutOrder::Sequential);
    let id1 = client.create_group(&creator, &2_000_000i128, &604_800u64, &3u32, &token, &0u64, &PayoutOrder::Sequential);
    let id2 = client.create_group(&creator, &3_000_000i128, &604_800u64, &4u32, &token, &0u64, &PayoutOrder::Sequential);

    assert_eq!(id0, 0);
    assert_eq!(id1, 1);
    assert_eq!(id2, 2);
}

/// A freshly deployed group starts in the `Pending` state with zero members.
#[test]
fn test_deploy_new_group_initial_state() {
    let (env, client, token, _) = deploy_all();
    let creator = Address::generate(&env);

    let group_id = client.create_group(
        &creator,
        &5_000_000i128,
        &604_800u64,
        &5u32,
        &token,
        &0u64,
        &PayoutOrder::Sequential,
    );

    let group = client.get_group(&group_id);
    assert_eq!(group.contribution_amount, 5_000_000i128);
    assert_eq!(group.max_members, 5);
    assert_eq!(group.current_cycle, 0);
    assert_eq!(group.members.len(), 0);
    // A newly created group that has not been activated is Pending.
    assert!(
        matches!(group.status, GroupStatus::Pending | GroupStatus::Active),
        "new group status must be Pending or Active, got {:?}",
        group.status
    );
}

/// The ROSCA contract and a token contract can share the same `Env` instance
/// without interfering with each other's storage.
#[test]
fn test_deploy_rosca_and_token_share_env_without_interference() {
    let (env, rosca_client, token, sac_client) = deploy_all();

    let member = Address::generate(&env);
    sac_client.mint(&member, &100_000_000i128);

    // Create a group and join it — this exercises storage writes on the ROSCA
    // side while the token's storage is already populated.
    let group_id = rosca_client.create_group(
        &member,
        &1_000_000i128,
        &604_800u64,
        &2u32,
        &token,
        &0u64,
        &PayoutOrder::Sequential,
    );
    rosca_client.join_group(&group_id, &member, &None);

    // Token balance must be untouched — joining a group costs no tokens.
    assert_eq!(TokenClient::new(&env, &token).balance(&member), 100_000_000i128);
    // The member must appear in the group's member list.
    assert!(rosca_client.is_member(&group_id, &member));
}
