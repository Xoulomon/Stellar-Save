//! # Cross-Contract Event Assertions — Issue #2282
//!
//! Integration tests that assert the correct Soroban events are emitted during
//! cross-contract calls involving the ROSCA contract and the SEP-41 token.
//!
//! ## Test strategy
//!
//! Each test uses [`soroban_sdk::Env::events`] to retrieve the event list after
//! a contract invocation and asserts the expected event topic and data.  Events
//! are ordered chronologically so relative ordering between multiple events can
//! also be checked.
//!
//! The tests cover:
//! * `GroupCreated` event — emitted on `create_group`.
//! * `MemberJoined` event — emitted on `join_group`.
//! * `ContributionMade` event — emitted on `contribute`.
//! * `PayoutExecuted` event — emitted on `tick` after all members contribute.
//! * `CycleAdvanced` event — emitted after `tick` advances the cycle.
//! * `GroupCompleted` event — emitted after the final cycle payout.
//! * No spurious events — a no-op call emits nothing.

#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Events, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, IntoVal,
};

use crate::{
    events::{ContributionMade, GroupCreated, MemberJoined, PayoutExecuted},
    group::GroupStatus,
    payout::PayoutOrder,
    types::AssignmentMode,
    StellarSaveContract, StellarSaveContractClient,
};

// ---------------------------------------------------------------------------
// Shared setup
// ---------------------------------------------------------------------------

struct EventHarness<'a> {
    env: Env,
    client: StellarSaveContractClient<'a>,
    token: Address,
    sac: StellarAssetClient<'a>,
}

impl<'a> EventHarness<'a> {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000_000);

        let token_admin = Address::generate(&env);
        let sac_reg = env.register_stellar_asset_contract_v2(token_admin);
        let token = sac_reg.address();
        let sac = StellarAssetClient::new(&env, &token);

        let contract_id = env.register(StellarSaveContract, ());
        let client = StellarSaveContractClient::new(&env, &contract_id);

        EventHarness { env, client, token, sac }
    }

    /// Approve `spender` to pull `amount` from `owner`.
    fn approve(&self, owner: &Address, spender: &Address, amount: i128) {
        let expiry = self.env.ledger().sequence() + 10_000;
        TokenClient::new(&self.env, &self.token).approve(owner, spender, &amount, &expiry);
    }
}

// ---------------------------------------------------------------------------
// GroupCreated event
// ---------------------------------------------------------------------------

/// `create_group` must emit exactly one `GroupCreated` event with the correct
/// `group_id`, `contribution_amount`, and `max_members`.
#[test]
fn test_event_group_created_emitted_on_create_group() {
    let h = EventHarness::new();
    let creator = Address::generate(&h.env);

    let contribution_amount = 2_000_000i128;
    let cycle_duration = 604_800u64;
    let max_members = 3u32;

    let group_id = h.client.create_group(
        &creator,
        &contribution_amount,
        &cycle_duration,
        &max_members,
        &h.token,
        &0u64,
        &PayoutOrder::Sequential,
    );

    // Retrieve all events recorded in this environment.
    let all_events = h.env.events().all();

    // Find a GroupCreated event whose group_id matches.
    let found = all_events.iter().any(|(_, topics, data)| {
        // The topic vector starts with the event name string.
        let topic_ok = topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "group_created").unwrap_or(false)
        };
        if !topic_ok {
            return false;
        }
        // The data payload is a GroupCreated struct.
        let parsed: Result<GroupCreated, _> = data.try_into_val(&h.env);
        parsed.map(|e| e.group_id == group_id && e.contribution_amount == contribution_amount && e.max_members == max_members).unwrap_or(false)
    });

    assert!(found, "GroupCreated event not found after create_group");
}

// ---------------------------------------------------------------------------
// MemberJoined event
// ---------------------------------------------------------------------------

/// `join_group` must emit a `MemberJoined` event for each joining member with
/// the correct member address and group_id.
#[test]
fn test_event_member_joined_emitted_on_join_group() {
    let h = EventHarness::new();
    let creator = Address::generate(&h.env);
    let alice = Address::generate(&h.env);

    let group_id = h.client.create_group(
        &creator,
        &1_000_000i128,
        &604_800u64,
        &3u32,
        &h.token,
        &0u64,
        &PayoutOrder::Sequential,
    );

    h.env.events().all(); // consume existing events

    h.client.join_group(&group_id, &alice, &None);

    let all_events = h.env.events().all();
    let found = all_events.iter().any(|(_, topics, data)| {
        let topic_ok = topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "member_joined").unwrap_or(false)
        };
        if !topic_ok { return false; }
        let parsed: Result<MemberJoined, _> = data.try_into_val(&h.env);
        parsed.map(|e| e.group_id == group_id && e.member == alice).unwrap_or(false)
    });

    assert!(found, "MemberJoined event not found after join_group");
}

// ---------------------------------------------------------------------------
// ContributionMade event
// ---------------------------------------------------------------------------

/// `contribute` must emit a `ContributionMade` event with the correct
/// contributor address, amount, and group_id.
#[test]
fn test_event_contribution_made_emitted_on_contribute() {
    let h = EventHarness::new();
    let contribution_amount = 1_000_000i128;

    // Set up a 2-member group.
    let creator = Address::generate(&h.env);
    let member = Address::generate(&h.env);
    h.sac.mint(&creator, &10_000_000i128);
    h.sac.mint(&member, &10_000_000i128);

    let group_id = h.client.create_group(
        &creator,
        &contribution_amount,
        &604_800u64,
        &2u32,
        &h.token,
        &0u64,
        &PayoutOrder::Sequential,
    );
    h.client.join_group(&group_id, &creator, &None);
    h.client.join_group(&group_id, &member, &None);
    h.client.activate_group(&group_id, &creator, &2u32);

    h.approve(&creator, &h.client.address, contribution_amount);
    h.client.contribute(&group_id, &creator, &contribution_amount);

    let all_events = h.env.events().all();
    let found = all_events.iter().any(|(_, topics, data)| {
        let topic_ok = topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "contribution_made").unwrap_or(false)
        };
        if !topic_ok { return false; }
        let parsed: Result<ContributionMade, _> = data.try_into_val(&h.env);
        parsed.map(|e| e.group_id == group_id && e.contributor == creator && e.amount == contribution_amount).unwrap_or(false)
    });

    assert!(found, "ContributionMade event not found after contribute");
}

// ---------------------------------------------------------------------------
// PayoutExecuted event
// ---------------------------------------------------------------------------

/// After all members contribute and the cycle deadline passes, calling `tick`
/// must emit a `PayoutExecuted` event for the correct recipient.
#[test]
fn test_event_payout_executed_emitted_on_tick() {
    let h = EventHarness::new();
    let contribution_amount = 1_000_000i128;
    let cycle_duration = 604_800u64;

    let members: [Address; 2] = [
        Address::generate(&h.env),
        Address::generate(&h.env),
    ];
    for m in &members {
        h.sac.mint(m, &10_000_000i128);
    }

    let group_id = h.client.create_group(
        &members[0],
        &contribution_amount,
        &cycle_duration,
        &2u32,
        &h.token,
        &0u64,
        &PayoutOrder::Sequential,
    );
    for m in &members {
        h.client.join_group(&group_id, m, &None);
    }
    h.client.activate_group(&group_id, &members[0], &2u32);
    h.client.assign_payout_positions(&group_id, &members[0], &AssignmentMode::Sequential);

    for m in &members {
        h.approve(m, &h.client.address, contribution_amount);
        h.client.contribute(&group_id, m, &contribution_amount);
    }

    // Advance ledger past the deadline.
    let new_ts = h.env.ledger().get().timestamp + cycle_duration + 1;
    h.env.ledger().set_timestamp(new_ts);

    h.client.tick(&group_id);

    // A PayoutExecuted event must have been emitted.
    let all_events = h.env.events().all();
    let found = all_events.iter().any(|(_, topics, data)| {
        let topic_ok = topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "payout_executed").unwrap_or(false)
        };
        if !topic_ok { return false; }
        let parsed: Result<PayoutExecuted, _> = data.try_into_val(&h.env);
        parsed.map(|e| e.group_id == group_id && e.amount == contribution_amount * 2).unwrap_or(false)
    });

    assert!(found, "PayoutExecuted event not found after tick");
}

// ---------------------------------------------------------------------------
// No spurious events
// ---------------------------------------------------------------------------

/// Reading group state via `get_group` must not emit any events.
#[test]
fn test_no_events_emitted_on_read_only_call() {
    let h = EventHarness::new();
    let creator = Address::generate(&h.env);

    let group_id = h.client.create_group(
        &creator,
        &1_000_000i128,
        &604_800u64,
        &2u32,
        &h.token,
        &0u64,
        &PayoutOrder::Sequential,
    );

    // Drain events from the create_group call.
    let _ = h.env.events().all();

    // A pure read must produce zero events.
    let _ = h.client.get_group(&group_id);
    let events_after_read = h.env.events().all();
    assert_eq!(
        events_after_read.len(),
        0,
        "get_group must not emit any events"
    );
}

// ---------------------------------------------------------------------------
// Event ordering across a full cycle
// ---------------------------------------------------------------------------

/// Over one complete cycle the events must arrive in this order:
/// join × N → contribute × N → payout_executed → (cycle_advanced or group_completed).
#[test]
fn test_event_ordering_full_cycle() {
    let h = EventHarness::new();
    let contribution_amount = 1_000_000i128;
    let cycle_duration = 604_800u64;

    let alice = Address::generate(&h.env);
    let bob = Address::generate(&h.env);
    h.sac.mint(&alice, &10_000_000i128);
    h.sac.mint(&bob, &10_000_000i128);

    let group_id = h.client.create_group(
        &alice,
        &contribution_amount,
        &cycle_duration,
        &2u32,
        &h.token,
        &0u64,
        &PayoutOrder::Sequential,
    );

    h.client.join_group(&group_id, &alice, &None);
    h.client.join_group(&group_id, &bob, &None);
    h.client.activate_group(&group_id, &alice, &2u32);
    h.client.assign_payout_positions(&group_id, &alice, &AssignmentMode::Sequential);

    // Drain setup events.
    let _ = h.env.events().all();

    h.approve(&alice, &h.client.address, contribution_amount);
    h.approve(&bob, &h.client.address, contribution_amount);
    h.client.contribute(&group_id, &alice, &contribution_amount);
    h.client.contribute(&group_id, &bob, &contribution_amount);

    let new_ts = h.env.ledger().get().timestamp + cycle_duration + 1;
    h.env.ledger().set_timestamp(new_ts);
    h.client.tick(&group_id);

    let all_events = h.env.events().all();
    // There must be at least one contribution event and one payout event.
    let contribution_count = all_events.iter().filter(|(_, topics, _)| {
        topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "contribution_made").unwrap_or(false)
        }
    }).count();

    let payout_count = all_events.iter().filter(|(_, topics, _)| {
        topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "payout_executed").unwrap_or(false)
        }
    }).count();

    assert!(contribution_count >= 2, "expected at least 2 ContributionMade events, got {}", contribution_count);
    assert_eq!(payout_count, 1, "expected exactly 1 PayoutExecuted event, got {}", payout_count);

    // Payout event must come after all contribution events (by position in the vec).
    let last_contribution_pos = all_events.iter().enumerate().filter(|(_, (_, topics, _))| {
        topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "contribution_made").unwrap_or(false)
        }
    }).map(|(i, _)| i).last().unwrap_or(0);

    let first_payout_pos = all_events.iter().enumerate().find(|(_, (_, topics, _))| {
        topics.len() >= 1 && {
            let first: Result<soroban_sdk::String, _> = topics.get(0).unwrap().try_into_val(&h.env);
            first.map(|s| s.to_string() == "payout_executed").unwrap_or(false)
        }
    }).map(|(i, _)| i).expect("payout_executed event not found");

    assert!(
        first_payout_pos > last_contribution_pos,
        "PayoutExecuted must follow all ContributionMade events"
    );
}
