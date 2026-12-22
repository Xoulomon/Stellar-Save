//! Shared test utilities for all contract tests.
//!
//! This module provides common test helpers to avoid duplication across multiple
//! test files: environment setup, client initialization, token utilities, and
//! common test scenario builders.
//!
//! ## Shared Storage Fixtures (issue #1717)
//! `store_contract_config`, `store_group`, `store_token_config`, `store_test_group`
//! and `store_test_group_with_status` replace the duplicated local setup code that
//! previously existed in `admin_actions_tests.rs` and `auto_contribution_tests.rs`.
//!
//! ## Consolidated test utils
//! `create_env` and `generate_address` are imported from `stellar_save_common::test_support`
//! (the canonical location). `generate_addresses` and `create_string` were removed as
//! dead code (they were never called from any test).

#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::StellarAssetClient,
    Address, Env, String,
};
use stellar_save_common::test_support::create_env;

use crate::group::{Group, GroupStatus, TokenConfig};
use crate::storage::StorageKeyBuilder;
use crate::types::ContractConfig;
use crate::{StellarSaveContract, StellarSaveContractClient};

// ─── Environment & Client Setup ──────────────────────────────────────

/// Create the canonical mock contract environment for contract tests.
pub fn setup_test_env() -> Env {
    create_env()
}

/// Alias for code that reads more naturally than `setup_test_env`.
pub fn create_test_env() -> Env {
    setup_test_env()
}

/// Initialize the StellarSave contract and return all necessary test components.
///
/// This is the primary setup function for integration tests. It:
/// - Creates a test environment
/// - Registers a mock SEP-41 token (Stellar Asset Contract)
/// - Deploys the StellarSave contract
/// - Returns all components needed for testing
///
/// # Returns
/// A tuple of `(env, client, token_address, token_client)` where:
/// - `env`: The Soroban test environment
/// - `client`: The generated StellarSaveContractClient for contract interaction
/// - `token_address`: The address of the deployed mock token
/// - `token_client`: StellarAssetClient for token operations
pub fn setup<'a>() -> (
    Env,
    StellarSaveContractClient<'a>,
    Address,
    StellarAssetClient<'a>,
) {
    let env = setup_test_env();

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = sac.address();
    let sac_client = StellarAssetClient::new(&env, &token);

    let contract_id = env.register(StellarSaveContract, ());
    let client = StellarSaveContractClient::new(&env, &contract_id);

    (env, client, token, sac_client)
}

/// Deploy a fresh mock SEP-41 token (Stellar Asset Contract).
///
/// Useful when you need multiple independent token instances or want to
/// test multi-token scenarios.
///
/// # Arguments
/// * `env` - The Soroban environment
///
/// # Returns
/// The address of the newly deployed token contract
pub fn deploy_mock_token(env: &Env) -> Address {
    let admin = generate_address(env);
    env.register_stellar_asset_contract_v2(admin).address()
}

// ─── Token Utilities ─────────────────────────────────────────────────

/// Mint tokens to an address.
///
/// Converts XLM amounts (in whole units) to stroops and mints the specified
/// quantity to the target address.
///
/// # Arguments
/// * `sac` - StellarAssetClient for the token contract
/// * `address` - The address to mint tokens to
/// * `xlm` - Number of XLM to mint (will be converted to stroops)
pub fn mint(sac: &StellarAssetClient, address: &Address, xlm: i128) {
    sac.mint(address, &(xlm * crate::xlm::STROOPS_PER_XLM));
}

/// Convert stroops to XLM (whole units).
///
/// # Arguments
/// * `stroops` - Amount in stroops
///
/// # Returns
/// Amount in XLM
pub fn stroops_to_xlm(stroops: i128) -> i128 {
    stroops / crate::xlm::STROOPS_PER_XLM
}

// ─── Group Setup Utilities ───────────────────────────────────────────

/// Create a test group with 3 members and return all details.
///
/// This is a convenience builder that:
/// - Creates a group with the specified parameters
/// - Generates three addresses (alice, bob, carol)
/// - Mints tokens to each member
/// - Adds all members to the group
///
/// # Arguments
/// * `env` - The Soroban environment
/// * `client` - The StellarSaveContractClient
/// * `sac` - StellarAssetClient for minting tokens
/// * `contribution_amount` - Required contribution per cycle (in stroops)
/// * `cycle_duration` - Duration of each cycle (in seconds)
/// * `initial_balance_xlm` - Initial balance to mint to each member (in XLM)
///
/// # Returns
/// A tuple of `(group_id, alice_address, bob_address, carol_address)`
pub fn setup_3_member_group_with_params(
    env: &Env,
    client: &StellarSaveContractClient,
    sac: &StellarAssetClient,
    contribution_amount: i128,
    cycle_duration: u32,
    initial_balance_xlm: i128,
) -> (u64, Address, Address, Address) {
    let creator = Address::generate(env);
    let alice = Address::generate(env);
    let bob = Address::generate(env);
    let carol = Address::generate(env);

    let token_address = sac.address.clone();
    let cycle_duration_u64 = u64::from(cycle_duration);
    let group_id = client.create_group(
        &creator,
        &contribution_amount,
        &cycle_duration_u64,
        &3u32,
        &token_address,
        &0u64,
        &crate::payout::PayoutOrder::Sequential,
    );

    mint(sac, &alice, initial_balance_xlm);
    mint(sac, &bob, initial_balance_xlm);
    mint(sac, &carol, initial_balance_xlm);

    let _ = crate::StellarSaveContract::join_group(env.clone(), group_id, alice.clone(), None);
    let _ = crate::StellarSaveContract::join_group(env.clone(), group_id, bob.clone(), None);
    let _ = crate::StellarSaveContract::join_group(env.clone(), group_id, carol.clone(), None);

    (group_id, alice, bob, carol)
}

/// Create a test group with 3 members using default parameters.
///
/// Uses standard parameters:
/// - Contribution: 10 XLM (100,000,000 stroops)
/// - Cycle duration: 10 seconds
/// - Initial balance: 100 XLM per member
///
/// # Arguments
/// * `env` - The Soroban environment
/// * `client` - The StellarSaveContractClient
/// * `sac` - StellarAssetClient for minting tokens
///
/// # Returns
/// A tuple of `(group_id, alice_address, bob_address, carol_address)`
pub fn setup_3_member_group(
    env: &Env,
    client: &StellarSaveContractClient,
    sac: &StellarAssetClient,
) -> (u64, Address, Address, Address) {
    let contribution = 10 * crate::xlm::STROOPS_PER_XLM;
    setup_3_member_group_with_params(env, client, sac, contribution, 10u32, 100)
}

/// Create a named set of deterministic test users.
///
/// This factory centralizes address generation and keeps test setup readable
/// when a scenario needs several independent identities.
#[derive(Clone)]
pub struct TestUsers {
    pub users: soroban_sdk::Vec<Address>,
}

impl TestUsers {
    pub fn new(env: &Env, count: usize) -> Self {
        Self {
            users: generate_addresses(env, count),
        }
    }

    pub fn get(&self, index: u32) -> Address {
        self.users.get(index).expect("test user index is in bounds")
    }

    pub fn len(&self) -> u32 {
        self.users.len()
    }

    pub fn is_empty(&self) -> bool {
        self.users.is_empty()
    }
}

#[cfg(test)]
mod test_utils_tests {
    use super::*;

    #[test]
    fn test_user_factory_creates_independent_addresses() {
        let env = create_env();
        let users = TestUsers::new(&env, 3);
        assert_eq!(users.len(), 3);
        assert_ne!(users.get(0), users.get(1));
        assert_ne!(users.get(1), users.get(2));
    }

    #[test]
    fn mock_token_factory_deploys_callable_token() {
        let env = create_env();
        env.mock_all_auths();
        let token = MockToken::deploy(&env);
        let client = token.client(&env);
        assert_eq!(client.decimals(), 7);
    }
}

/// Factory for an independent mock SEP-41 token.
pub struct MockToken {
    pub address: Address,
}

/// Create a mock token in the supplied test environment.
pub fn create_mock_token(env: &Env) -> MockToken {
    let admin = generate_address(env);
    MockToken {
        address: env.register_stellar_asset_contract_v2(admin).address(),
    }
}

impl MockToken {
    pub fn deploy(env: &Env) -> Self {
        Self {
            address: deploy_mock_token(env),
        }
    }

    pub fn client<'a>(&self, env: &'a Env) -> StellarAssetClient<'a> {
        StellarAssetClient::new(env, &self.address)
    }
}

// ─── TestHarness ──────────────────────────────────────────────────────────────

/// A self-contained single-contract test environment.
///
/// `TestHarness` owns the Soroban environment, the deployed ROSCA contract,
/// and a pre-registered SEP-41 mock token so test cases can call contract
/// methods without repeating environment setup boilerplate.
///
/// # Usage
/// ```rust,ignore
/// let h = TestHarness::new();
/// let group_id = h.new_group(10_000_000, 604_800, 3);
/// h.fund_stroops(&some_address, 50_000_000);
/// let result = h.client().get_group(&group_id);
/// ```
pub struct TestHarness {
    /// The shared Soroban test environment.
    pub env: Env,
    /// Address of the deployed stellar-save ROSCA contract.
    pub contract_id: Address,
    /// Address of the registered SEP-41 mock token (Stellar Asset Contract).
    pub token: Address,
    /// SAC admin client, used internally to mint tokens.
    sac: soroban_sdk::token::StellarAssetClient<'static>,
}

impl TestHarness {
    /// Create a fresh environment with the ROSCA contract and a mock SEP-41
    /// token deployed and all auths mocked.
    pub fn new() -> TestHarness {
        let env = create_env();
        env.ledger().set_timestamp(1_000_000);

        let token_admin = Address::generate(&env);
        let sac_registered = env.register_stellar_asset_contract_v2(token_admin);
        let token = sac_registered.address();

        // SAFETY: the SAC client borrows `env`, which we box so the lifetime
        // survives for the struct.  The harness itself is single-threaded and
        // dropped at test exit.  Extending to `'static` is safe here because
        // `Env` itself is `Clone`/`Send`-safe and the SAC address is stable.
        let sac: soroban_sdk::token::StellarAssetClient<'static> = unsafe {
            core::mem::transmute(soroban_sdk::token::StellarAssetClient::new(&env, &token))
        };

        let contract_id = env.register(StellarSaveContract, ());

        TestHarness {
            env,
            contract_id,
            token,
            sac,
        }
    }

    /// Return a fresh `StellarSaveContractClient` bound to this environment.
    ///
    /// A new client is created on every call; callers should bind the result
    /// to a local variable if they need to call multiple methods.
    pub fn client(&self) -> StellarSaveContractClient<'_> {
        StellarSaveContractClient::new(&self.env, &self.contract_id)
    }

    /// Mint `amount` stroops of the harness token to `address`.
    pub fn fund_stroops(&self, address: &Address, amount: i128) {
        self.sac.mint(address, &amount);
    }

    /// Create a group backed by the harness token and return its `group_id`.
    ///
    /// # Arguments
    /// * `contribution_amount` – required contribution per cycle in stroops
    /// * `cycle_duration`      – cycle length in seconds
    /// * `max_members`         – maximum number of members in the group
    pub fn new_group(
        &self,
        contribution_amount: i128,
        cycle_duration: u64,
        max_members: u32,
    ) -> u64 {
        let creator = Address::generate(&self.env);
        self.client().create_group(
            &creator,
            &contribution_amount,
            &cycle_duration,
            &max_members,
            &self.token,
            &0u64,
            &crate::payout::PayoutOrder::Sequential,
        )
    }
}

/// Generate a new test address.
///
/// # Arguments
/// * `env` - The Soroban environment
///
/// # Returns
/// A new unique address
pub fn generate_address(env: &Env) -> Address {
    Address::generate(env)
}

/// Batch-generate multiple test addresses.
///
/// # Arguments
/// * `env` - The Soroban environment
/// * `count` - Number of addresses to generate
///
/// # Returns
/// A vector of unique addresses
pub fn generate_addresses(env: &Env, count: usize) -> soroban_sdk::Vec<Address> {
    let mut addresses = soroban_sdk::Vec::new(env);
    for _ in 0..count {
        addresses.push_back(Address::generate(env));
    }
    addresses
}

// ─── String Utilities ────────────────────────────────────────────────────────

/// Create a test string with the given content.
///
/// # Arguments
/// * `env` - The Soroban environment
/// * `content` - The string content
///
/// # Returns
/// A Soroban String instance
pub fn create_string(env: &Env, content: &str) -> String {
    String::from_str(env, content)
}

// ─── Shared Storage Fixtures (issue #1717) ───────────────────────────────────
//
// The following helpers centralise test-setup code that was previously
// duplicated between admin_actions_tests.rs and auto_contribution_tests.rs
// (and any future test module that needs the same state seeded).

/// Build a minimal ContractConfig with the given admin address.
///
/// All limits are set to permissive defaults so tests focus on the
/// feature under test rather than limit validation.
///
/// # Arguments
/// * `admin` - The address that will act as protocol admin
pub fn make_contract_config(admin: &Address) -> ContractConfig {
    ContractConfig {
        admin: admin.clone(),
        min_contribution: 1_000_000,
        max_contribution: 1_000_000_000_000,
        min_members: 2,
        max_members: 20,
        min_cycle_duration: 86_400,
        max_cycle_duration: 2_592_000,
        treasury: None,
        creation_fee: 0,
    }
}

/// Persist a ContractConfig built with `make_contract_config` into test storage.
///
/// # Arguments
/// * `env`   - The Soroban environment
/// * `admin` - The address that will act as protocol admin
pub fn store_contract_config(env: &Env, admin: &Address) {
    env.storage().persistent().set(
        &StorageKeyBuilder::contract_config(),
        &make_contract_config(admin),
    );
}

/// Persist a `Group` record and its `GroupStatus` into test storage.
///
/// Writes both the group data key and the separate status key so callers do
/// not have to remember to set both records.
pub fn store_group(env: &Env, group: &Group, status: GroupStatus) {
    env.storage()
        .persistent()
        .set(&StorageKeyBuilder::group_data(group.id), group);
    env.storage()
        .persistent()
        .set(&StorageKeyBuilder::group_status(group.id), &status);
}

/// Persist a 7-decimal `TokenConfig` for `group_id` into test storage.
pub fn store_token_config(env: &Env, group_id: u64, token: &Address) {
    env.storage().persistent().set(
        &StorageKeyBuilder::group_token_config(group_id),
        &TokenConfig {
            token_address: token.clone(),
            token_decimals: 7,
        },
    );
}

/// Persist a minimal `Group` record into test storage.
///
/// Only the bare-minimum fields needed for most admin / non-contribution tests
/// are seeded here. The group starts with default parameters and no members.
///
/// # Arguments
/// * `env`      - The Soroban environment
/// * `group_id` - Numeric identifier for the group
/// * `creator`  - Address of the group creator / owner
pub fn store_test_group(env: &Env, group_id: u64, creator: &Address) {
    let g = Group::new(
        env,
        group_id,
        creator.clone(),
        1_000_000,
        604_800,
        5,
        2,
        1000,
        0,
    );
    env.storage()
        .persistent()
        .set(&StorageKeyBuilder::group_data(group_id), &g);
}

/// Persist a minimal `Group` (see `store_test_group`) together with the given
/// `GroupStatus` into test storage.
///
/// # Arguments
/// * `env`      - The Soroban environment
/// * `group_id` - Numeric identifier for the group
/// * `creator`  - Address of the group creator / owner
/// * `status`   - The initial `GroupStatus` to assign
pub fn store_test_group_with_status(
    env: &Env,
    group_id: u64,
    creator: &Address,
    status: GroupStatus,
) {
    let g = Group::new(
        env,
        group_id,
        creator.clone(),
        1_000_000,
        604_800,
        5,
        2,
        1000,
        0,
    );
    store_group(env, &g, status);
}
