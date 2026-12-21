//! Stable event topic names (Issue #2253).
//!
//! Every event the contract publishes uses one of these constants as its first
//! topic. Off-chain indexers key on these exact strings, so **a value here is
//! part of the public interface**: changing one is a breaking change governed by
//! `docs/adr/ADR-007-event-schema-versioning.md`. The golden list in the tests
//! of `events.rs` fails when a name is edited, added or removed without a
//! deliberate update.
//!
//! Two legacy names are not snake_case and are kept as-is for compatibility:
//! `GroupUpdated` and `GroupDeleted` (these also carry the group id as a second
//! topic).

pub const AUTO_CONTRIBUTION_EXECUTED: &str = "auto_contribution_executed";
pub const AUTO_CONTRIBUTION_FAILED: &str = "auto_contribution_failed";
pub const CONTRACT_PAUSED: &str = "contract_paused";
pub const CONTRACT_UNPAUSED: &str = "contract_unpaused";
pub const CONTRACT_UPGRADED: &str = "contract_upgraded";
pub const CONTRIBUTION_AMOUNT_CHANGED: &str = "contribution_amount_changed";
pub const CONTRIBUTION_AMOUNT_PROPOSED: &str = "contribution_amount_proposed";
pub const CONTRIBUTION_DUE: &str = "contribution_due";
pub const CONTRIBUTION_MADE: &str = "contribution_made";
pub const CONTRIBUTION_MISSED: &str = "contribution_missed";
pub const CONTRIBUTION_RECEIPT: &str = "contribution_receipt";
pub const CONTRIBUTION_VERIFIED: &str = "contribution_verified";
pub const CYCLE_ADVANCED: &str = "cycle_advanced";
pub const CYCLE_DEADLINE_EXTENDED: &str = "cycle_deadline_extended";
pub const DISPUTE_RAISED: &str = "dispute_raised";
pub const DISPUTE_RESOLVED: &str = "dispute_resolved";
pub const EMERGENCY_WITHDRAWAL: &str = "emergency_withdrawal";
pub const FEE_PAID: &str = "fee_paid";
pub const GRACE_PERIOD_CONTRIBUTION: &str = "grace_period_contribution";
pub const GROUP_ACTIVATED: &str = "group_activated";
pub const GROUP_ARCHIVED: &str = "group_archived";
pub const GROUP_CLONED: &str = "group_cloned";
pub const GROUP_COMPLETED: &str = "group_completed";
pub const GROUP_CREATED: &str = "group_created";
pub const GROUP_DISSOLVED: &str = "group_dissolved";
pub const GROUP_METADATA_UPDATED: &str = "group_metadata_updated";
pub const GROUP_PAUSED: &str = "group_paused";
pub const GROUP_RATED: &str = "group_rated";
pub const GROUP_STATUS_CHANGED: &str = "group_status_changed";
pub const GROUP_UNPAUSED: &str = "group_unpaused";
pub const GROUPS_MERGED: &str = "groups_merged";
pub const INVITATION_REVOKED: &str = "invitation_revoked";
pub const MEMBER_INVITED: &str = "member_invited";
pub const MEMBER_JOINED: &str = "member_joined";
pub const MEMBER_LEFT: &str = "member_left";
pub const MEMBER_REFERRED: &str = "member_referred";
pub const MEMBER_REMOVED: &str = "member_removed";
pub const MILESTONE_REACHED: &str = "milestone_reached";
pub const PAYOUT_EXECUTED: &str = "payout_executed";
pub const PENALTY_APPLIED: &str = "penalty_applied";
pub const PENALTY_RECOVERED: &str = "penalty_recovered";
pub const REFUND_ISSUED: &str = "refund_issued";
pub const REWARD_CLAIMED: &str = "reward_claimed";
pub const GROUP_UPDATED: &str = "GroupUpdated";
pub const GROUP_DELETED: &str = "GroupDeleted";

/// Every topic name, in declaration order. Used by tests to enforce uniqueness
/// and the naming convention.
pub const ALL: &[&str] = &[
    AUTO_CONTRIBUTION_EXECUTED,
    AUTO_CONTRIBUTION_FAILED,
    CONTRACT_PAUSED,
    CONTRACT_UNPAUSED,
    CONTRACT_UPGRADED,
    CONTRIBUTION_AMOUNT_CHANGED,
    CONTRIBUTION_AMOUNT_PROPOSED,
    CONTRIBUTION_DUE,
    CONTRIBUTION_MADE,
    CONTRIBUTION_MISSED,
    CONTRIBUTION_RECEIPT,
    CONTRIBUTION_VERIFIED,
    CYCLE_ADVANCED,
    CYCLE_DEADLINE_EXTENDED,
    DISPUTE_RAISED,
    DISPUTE_RESOLVED,
    EMERGENCY_WITHDRAWAL,
    FEE_PAID,
    GRACE_PERIOD_CONTRIBUTION,
    GROUP_ACTIVATED,
    GROUP_ARCHIVED,
    GROUP_CLONED,
    GROUP_COMPLETED,
    GROUP_CREATED,
    GROUP_DISSOLVED,
    GROUP_METADATA_UPDATED,
    GROUP_PAUSED,
    GROUP_RATED,
    GROUP_STATUS_CHANGED,
    GROUP_UNPAUSED,
    GROUPS_MERGED,
    INVITATION_REVOKED,
    MEMBER_INVITED,
    MEMBER_JOINED,
    MEMBER_LEFT,
    MEMBER_REFERRED,
    MEMBER_REMOVED,
    MILESTONE_REACHED,
    PAYOUT_EXECUTED,
    PENALTY_APPLIED,
    PENALTY_RECOVERED,
    REFUND_ISSUED,
    REWARD_CLAIMED,
    GROUP_UPDATED,
    GROUP_DELETED,
];
