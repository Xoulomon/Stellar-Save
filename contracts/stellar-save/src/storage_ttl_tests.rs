//! Storage-class, TTL and footprint tests (Issue #2250).
//!
//! Policy lives in `storage.rs` (see [`crate::storage::extend_instance_ttl`]):
//! persistent entries are bumped on write, the contract instance is bumped per
//! state-changing entry point, temporary entries are left to expire.

#![cfg(test)]

extern crate std;

use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Ledger as _,
    },
    Address, Env,
};

use crate::constants::{TTL_EXTEND_TO_LEDGERS, TTL_THRESHOLD_LEDGERS};
use crate::storage::{extend_instance_ttl, PersistentWrite, StorageKeyBuilder};
use crate::test_utils::TestHarness;
use crate::StellarSaveContract;

fn registered() -> (Env, Address) {
    let env = Env::default();
    let id = env.register(StellarSaveContract, ());
    (env, id)
}

#[test]
fn set_persistent_stores_the_value_and_extends_ttl() {
    let (env, id) = registered();
    let key = StorageKeyBuilder::group_balance(1);
    env.as_contract(&id, || {
        env.set_persistent(&key, &42i128);
        assert_eq!(env.storage().persistent().get::<_, i128>(&key), Some(42));
        // A fresh entry starts at the network minimum; the helper must have
        // lifted it to the deliberate target.
        assert_eq!(
            env.storage().persistent().get_ttl(&key),
            TTL_EXTEND_TO_LEDGERS
        );
    });
}

#[test]
fn rewriting_an_entry_re_extends_its_ttl_once_it_decays() {
    let (env, id) = registered();
    let key = StorageKeyBuilder::group_balance(2);
    env.as_contract(&id, || env.set_persistent(&key, &1i128));

    // Age the ledger until the entry is below the bump threshold.
    let decay = TTL_EXTEND_TO_LEDGERS - TTL_THRESHOLD_LEDGERS + 10;
    env.ledger().with_mut(|l| l.sequence_number += decay);
    env.as_contract(&id, || {
        let ttl = env.storage().persistent().get_ttl(&key);
        assert!(
            ttl < TTL_THRESHOLD_LEDGERS,
            "entry should have decayed, ttl={ttl}"
        );
        env.set_persistent(&key, &2i128);
        assert_eq!(
            env.storage().persistent().get_ttl(&key),
            TTL_EXTEND_TO_LEDGERS
        );
        assert_eq!(env.storage().persistent().get::<_, i128>(&key), Some(2));
    });
}

#[test]
fn ttl_is_not_bumped_while_entry_is_above_threshold() {
    let (env, id) = registered();
    let key = StorageKeyBuilder::group_balance(3);
    env.as_contract(&id, || env.set_persistent(&key, &1i128));

    // Age by less than (target - threshold): still above the threshold, so a
    // bump must be a no-op and the remaining TTL must keep counting down.
    let age = 1_000u32;
    env.ledger().with_mut(|l| l.sequence_number += age);
    env.as_contract(&id, || {
        env.set_persistent(&key, &2i128);
        assert_eq!(
            env.storage().persistent().get_ttl(&key),
            TTL_EXTEND_TO_LEDGERS - age
        );
    });
}

#[test]
fn instance_ttl_is_extended_to_the_same_target() {
    let (env, id) = registered();
    env.as_contract(&id, || {
        extend_instance_ttl(&env);
        assert_eq!(env.storage().instance().get_ttl(), TTL_EXTEND_TO_LEDGERS);
    });
}

#[test]
fn create_group_leaves_every_new_entry_with_the_target_ttl() {
    let h = TestHarness::new();
    let group_id = h.new_group(10_000_000, 604_800, 3);

    h.env.as_contract(&h.contract_id, || {
        for key in [
            StorageKeyBuilder::group_data(group_id),
            StorageKeyBuilder::group_status(group_id),
            StorageKeyBuilder::group_token_config(group_id),
        ] {
            assert!(h.env.storage().persistent().has(&key));
            assert_eq!(
                h.env.storage().persistent().get_ttl(&key),
                TTL_EXTEND_TO_LEDGERS,
                "{key:?}"
            );
        }
        assert_eq!(h.env.storage().instance().get_ttl(), TTL_EXTEND_TO_LEDGERS);
    });
}

/// Footprint benchmark. The numbers are recorded in `GAS_OPTIMIZATION_REPORT.md`
/// and the bounds below act as a regression ceiling: a change that adds ledger
/// entries to `create_group` must update the report and these limits together.
#[test]
fn create_group_footprint_stays_within_recorded_ceiling() {
    let h = TestHarness::new();
    let creator = Address::generate(&h.env);
    h.client().create_group(
        &creator,
        &10_000_000i128,
        &604_800u64,
        &3u32,
        &h.token,
        &0u64,
        &crate::payout::PayoutOrder::Sequential,
    );
    let r = h.env.cost_estimate().resources();
    std::println!(
        "create_group footprint: write_entries={} write_bytes={} disk_read_entries={} \
         mem_read_entries={} instructions={} rent_bumps={}",
        r.write_entries,
        r.write_bytes,
        r.disk_read_entries,
        r.memory_read_entries,
        r.instructions,
        r.persistent_entry_rent_bumps
    );
    assert!(r.write_entries <= CREATE_GROUP_MAX_WRITE_ENTRIES);
    assert!(r.write_bytes <= CREATE_GROUP_MAX_WRITE_BYTES);
}

// Measured when added: write_entries=5, write_bytes=1556. Ceilings sit just above.
const CREATE_GROUP_MAX_WRITE_ENTRIES: u32 = 6;
const CREATE_GROUP_MAX_WRITE_BYTES: u32 = 2_000;
