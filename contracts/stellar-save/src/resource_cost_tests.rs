//! CPU / memory budget tests for the contribution hot path (Issue #2251).
//!
//! Each test builds an active group, resets the budget tracker, runs exactly one
//! contract call inside the contract's frame and reads the instruction and
//! memory cost back. The `*_MAX` constants are regression ceilings: a change
//! that makes a call more expensive must raise them deliberately.
//!
//! Before/after numbers are recorded in `GAS_OPTIMIZATION_REPORT.md`.

#![cfg(test)]

extern crate std;

use soroban_sdk::{testutils::Address as _, token::TokenClient, Address, Env, Vec};

use crate::group::GroupStatus;
use crate::storage::StorageKeyBuilder;
use crate::test_utils::TestHarness;
use crate::StellarSaveContract;

const AMOUNT: i128 = 10_000_000;
const CYCLE: u64 = 604_800;

struct Scenario {
    h: TestHarness,
    group_id: u64,
    member: Address,
}

/// Active 3-member group, one member funded and approved for several cycles.
fn scenario() -> Scenario {
    let h = TestHarness::new();
    h.env.mock_all_auths();
    let group_id = h.new_group(AMOUNT, CYCLE, 3);
    // `create_group` yields an Active group; seed the member profile directly
    // so the measurement covers only the contribution path.
    let member = Address::generate(&h.env);
    h.env.as_contract(&h.contract_id, || {
        h.env.storage().persistent().set(
            &StorageKeyBuilder::member_profile(group_id, member.clone()),
            &true,
        );
    });
    h.fund_stroops(&member, AMOUNT * 10);
    TokenClient::new(&h.env, &h.token).approve(
        &member,
        &h.contract_id,
        &(AMOUNT * 10),
        &(h.env.ledger().sequence() + 1_000),
    );
    Scenario {
        h,
        group_id,
        member,
    }
}

/// Runs `f` in the contract frame with a freshly reset budget and returns
/// `(cpu_instructions, memory_bytes)`.
fn measure<R>(h: &TestHarness, f: impl FnOnce(&Env) -> R) -> (R, u64, u64) {
    let mut budget = h.env.cost_estimate().budget();
    budget.reset_default();
    budget.reset_tracker();
    let out = h.env.as_contract(&h.contract_id, || f(&h.env));
    let budget = h.env.cost_estimate().budget();
    (
        out,
        budget.cpu_instruction_cost(),
        budget.memory_bytes_cost(),
    )
}

#[test]
fn contribute_cost_is_within_ceiling() {
    let s = scenario();
    let (res, cpu, mem) = measure(&s.h, |env| {
        StellarSaveContract::contribute(env.clone(), s.group_id, s.member.clone(), AMOUNT)
    });
    res.unwrap();
    std::println!("MEASURE contribute cpu={cpu} mem={mem}");
    assert!(
        cpu <= CONTRIBUTE_CPU_MAX,
        "contribute cpu {cpu} > {CONTRIBUTE_CPU_MAX}"
    );
    assert!(
        mem <= CONTRIBUTE_MEM_MAX,
        "contribute mem {mem} > {CONTRIBUTE_MEM_MAX}"
    );
}

#[test]
fn contribute_batch_of_three_cycles_is_within_ceiling() {
    let s = scenario();
    let cycles = Vec::from_array(&s.h.env, [0u32, 1, 2]);
    let (res, cpu, mem) = measure(&s.h, |env| {
        StellarSaveContract::contribute_batch(env.clone(), s.group_id, s.member.clone(), cycles)
    });
    res.unwrap();
    std::println!("MEASURE contribute_batch3 cpu={cpu} mem={mem}");
    assert!(cpu <= BATCH3_CPU_MAX, "batch cpu {cpu} > {BATCH3_CPU_MAX}");
    assert!(mem <= BATCH3_MEM_MAX, "batch mem {mem} > {BATCH3_MEM_MAX}");
}

/// Behavior guard for the batch path: the balance counter and per-cycle
/// totals must equal what three single contributions would have produced.
#[test]
fn contribute_batch_keeps_balance_and_cycle_totals_consistent() {
    let s = scenario();
    let cycles = Vec::from_array(&s.h.env, [0u32, 1, 2]);
    s.h.env.as_contract(&s.h.contract_id, || {
        StellarSaveContract::contribute_batch(
            s.h.env.clone(),
            s.group_id,
            s.member.clone(),
            cycles,
        )
        .unwrap();

        let balance: i128 =
            s.h.env
                .storage()
                .persistent()
                .get(&StorageKeyBuilder::group_balance(s.group_id))
                .unwrap();
        assert_eq!(balance, AMOUNT * 3);

        for c in 0..3u32 {
            let total: i128 =
                s.h.env
                    .storage()
                    .persistent()
                    .get(&StorageKeyBuilder::contribution_cycle_total(s.group_id, c))
                    .unwrap();
            let count: u32 =
                s.h.env
                    .storage()
                    .persistent()
                    .get(&StorageKeyBuilder::contribution_cycle_count(s.group_id, c))
                    .unwrap();
            assert_eq!((total, count), (AMOUNT, 1));
        }
    });
    assert_eq!(
        TokenClient::new(&s.h.env, &s.h.token).balance(&s.member),
        AMOUNT * 7
    );
}

#[test]
fn contribute_rejects_duplicates_and_wrong_amounts_without_state_change() {
    let s = scenario();
    let call = |amount: i128| {
        s.h.env.as_contract(&s.h.contract_id, || {
            StellarSaveContract::contribute(s.h.env.clone(), s.group_id, s.member.clone(), amount)
        })
    };
    assert!(call(AMOUNT + 1).is_err());
    call(AMOUNT).unwrap();
    assert!(call(AMOUNT).is_err());

    s.h.env.as_contract(&s.h.contract_id, || {
        let balance: i128 =
            s.h.env
                .storage()
                .persistent()
                .get(&StorageKeyBuilder::group_balance(s.group_id))
                .unwrap();
        assert_eq!(balance, AMOUNT);
        let group = StellarSaveContract::get_group(s.h.env.clone(), s.group_id).unwrap();
        assert_eq!(group.status, GroupStatus::Active);
    });
}

// Ceilings. Measured after the #2251 changes: contribute 574,714 cpu / 103,402
// mem; 3-cycle batch 937,328 cpu / 173,254 mem. The batch ceilings sit *below*
// the pre-change figures (991,848 / 181,884), so reverting the single balance
// write per batch fails this test.
const CONTRIBUTE_CPU_MAX: u64 = 600_000;
const CONTRIBUTE_MEM_MAX: u64 = 108_000;
const BATCH3_CPU_MAX: u64 = 960_000;
const BATCH3_MEM_MAX: u64 = 178_000;
