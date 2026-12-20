use core::fmt;
use soroban_sdk::{contracttype, Address, Env, Map};

/// Protocol-level maximum number of members per group.
/// Prevents unbounded storage growth and gas exhaustion.
/// Canonical definition: `crate::constants::MAX_MEMBERS`.
pub const MAX_MEMBERS: u32 = crate::constants::MAX_MEMBERS;

/// Configuration for the token used by a savings group.
///
/// Stored separately from `Group` under `StorageKey::GrpTok(group_id)` to
/// preserve backward compatibility with existing serialized groups.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TokenConfig {
    /// The SEP-41 token contract address for this group.
    /// Must be a valid deployed token contract on the same network.
    pub token_address: Address,
    /// Decimal precision of the token, cached from `decimals()` at group creation.
    /// Stored to avoid repeated cross-contract calls during contribution validation.
    /// Typical values: 7 for XLM, 6 for USDC.
    pub token_decimals: u32,
}

/// Represents the lifecycle states of a savings group.
///
/// Groups progress through these states during their lifetime:
/// - Pending: Newly created, waiting for minimum members
/// - Active: Accepting contributions and processing payouts
/// - Paused: Temporarily suspended (can be resumed)
/// - Completed: All cycles finished successfully
/// - Cancelled: Permanently terminated before completion
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum GroupStatus {
    /// Group is created but not yet active.
    /// Waiting for minimum members or creator activation.
    Pending,

    /// Group is actively running cycles.
    /// Members can contribute and payouts are processed.
    Active,

    /// Group is temporarily paused.
    /// No contributions accepted, but can be resumed.
    Paused,

    /// Group has completed all cycles successfully.
    /// All members have received their payouts.
    Completed,

    /// Group was cancelled before completion.
    /// Funds should be returned to contributors.
    Cancelled,
}

impl GroupStatus {
    /// Validates if a state transition is allowed.
    ///
    /// Valid transitions:
    /// - Pending → Active, Cancelled
    /// - Active → Paused, Completed, Cancelled
    /// - Paused → Active, Cancelled
    /// - Completed → (no transitions allowed)
    /// - Cancelled → (no transitions allowed)
    pub fn can_transition_to(&self, new_status: &GroupStatus) -> bool {
        // Same state is always valid
        if self == new_status {
            return true;
        }

        match (self, new_status) {
            // From Pending
            (GroupStatus::Pending, GroupStatus::Active) => true,
            (GroupStatus::Pending, GroupStatus::Cancelled) => true,

            // From Active
            (GroupStatus::Active, GroupStatus::Paused) => true,
            (GroupStatus::Active, GroupStatus::Completed) => true,
            (GroupStatus::Active, GroupStatus::Cancelled) => true,

            // From Paused
            (GroupStatus::Paused, GroupStatus::Active) => true,
            (GroupStatus::Paused, GroupStatus::Cancelled) => true,

            // Terminal states cannot transition to other states
            (GroupStatus::Completed, _) => false,
            (GroupStatus::Cancelled, _) => false,

            // All other transitions are invalid
            _ => false,
        }
    }

    /// Returns true if the group can accept contributions in this state.
    pub fn accepts_contributions(&self) -> bool {
        matches!(self, GroupStatus::Active)
    }

    /// Returns true if the group can process payouts in this state.
    pub fn can_process_payouts(&self) -> bool {
        matches!(self, GroupStatus::Active)
    }

    /// Returns true if this is a terminal state (no further transitions allowed).
    pub fn is_terminal(&self) -> bool {
        matches!(self, GroupStatus::Completed | GroupStatus::Cancelled)
    }

    /// Converts `GroupStatus` to its `u32` wire representation.
    ///
    /// Matches the `#[repr(u32)]` discriminants used in `status.rs`:
    /// `Pending=0`, `Active=1`, `Paused=2`, `Completed=3`, `Cancelled=4`.
    pub fn as_u32(&self) -> u32 {
        match self {
            GroupStatus::Pending => 0,
            GroupStatus::Active => 1,
            GroupStatus::Paused => 2,
            GroupStatus::Completed => 3,
            GroupStatus::Cancelled => 4,
        }
    }

    /// Converts a `u32` discriminant back to a `GroupStatus`.
    ///
    /// Returns `None` for any value outside the range 0–4.
    pub fn from_u32(value: u32) -> Option<Self> {
        match value {
            0 => Some(GroupStatus::Pending),
            1 => Some(GroupStatus::Active),
            2 => Some(GroupStatus::Paused),
            3 => Some(GroupStatus::Completed),
            4 => Some(GroupStatus::Cancelled),
            _ => None,
        }
    }
}

impl fmt::Display for GroupStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let status_str = match self {
            GroupStatus::Pending => "Pending",
            GroupStatus::Active => "Active",
            GroupStatus::Paused => "Paused",
            GroupStatus::Completed => "Completed",
            GroupStatus::Cancelled => "Cancelled",
        };
        write!(f, "{}", status_str)
    }
}
/// Core Group data structure representing a rotational savings group (ROSCA).
///
/// A Group manages the configuration and state of a savings circle where members
/// contribute a fixed amount each cycle and take turns receiving the pooled funds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Group {
    /// Unique identifier for the group.
    /// Generated sequentially when groups are created.
    pub id: u64,

    /// Address of the group creator.
    /// The creator has special privileges like starting the first cycle
    /// and potentially managing group settings.
    pub creator: Address,

    /// Fixed contribution amount in stroops (1 XLM = 10^7 stroops).
    /// All members must contribute this exact amount each cycle.
    /// Must be greater than 0.
    pub contribution_amount: i128,

    /// Duration of each cycle in seconds.
    /// Defines how long members have to contribute before payout.
    /// Common values: 604800 (1 week), 2592000 (30 days).
    /// Must be greater than 0.
    pub cycle_duration: u64,

    /// Maximum number of members allowed in the group.
    /// Once reached, no new members can join.
    /// Must be at least 2 (minimum for a meaningful ROSCA).
    /// Determines total number of cycles (one payout per member).
    pub max_members: u32,

    /// Minimum number of members required to activate the group.
    /// The group cannot start until this many members have joined.
    /// Must be at least 2 and not greater than max_members.
    pub min_members: u32,

    /// Current number of members in the group.
    /// Tracks how many members have joined.
    pub member_count: u32,

    /// Current cycle number (0-indexed).
    /// Increments after each successful payout.
    /// When current_cycle reaches max_members, the group is complete.
    pub current_cycle: u32,

    /// Whether the group is currently active and accepting contributions.
    /// Set to false when:
    /// - Group is paused by admin/creator
    /// - All cycles are complete
    /// - Group encounters an error state
    pub is_active: bool,

    /// Status of the group (Active or Completed).
    /// Replaces is_active for more explicit state management.
    pub status: GroupStatus,

    /// Timestamp when the group was created (Unix timestamp in seconds).
    /// Used for tracking group age and calculating cycle deadlines.
    pub created_at: u64,

    /// Whether the group has been started (first cycle activated).
    pub started: bool,

    /// Timestamp when the group was activated (Unix timestamp in seconds).
    /// Used for tracking when the first cycle started.
    /// Only set when started is true.
    pub started_at: u64,

    /// Whether members must provide a signed proof when contributing.
    /// If `true`, contributions require an additional signature verification step
    /// before the contribution amount is accepted.
    pub require_contribution_proof: bool,

    /// Whether the group allows the contribution amount to be changed between cycles.
    /// If `true`, the creator can propose a new amount and members can vote on it.
    /// Defaults to `false`; dynamic contributions are not yet enforced on-chain.
    pub allow_dynamic_contributions: bool,

    /// Grace period in seconds after the cycle deadline before a member is
    /// considered to have missed their contribution.
    /// Valid range: 0–604800 (0 to 7 days). Defaults to 0 (no grace period).
    pub grace_period_seconds: u64,

    /// When `true`, only addresses explicitly invited by the creator may join.
    /// Uninvited join attempts are rejected with `Unauthorized`.
    pub invitation_only: bool,

    /// Accumulated reward pool from contribution fees (1% of each contribution).
    /// Distributed equally among members who complete all cycles without missing
    /// a contribution. Denominated in stroops. Starts at 0.
    pub reward_pool: i128,

    /// Whether the group is temporarily paused by the creator.
    /// When `true`, contributions and payouts are blocked. Use `is_paused()` to
    /// check the combined paused state (this flag OR `status == Paused`).
    pub paused: bool,

    /// Whether penalty deductions are enabled for this group.
    /// When `true`, members who miss a contribution deadline are charged
    /// `penalty_amount` stroops (or a percentage if `penalty_amount == 0`).
    pub penalty_enabled: bool,

    /// Fixed penalty amount per missed cycle in stroops.
    /// A value of 0 means use a percentage-based penalty instead.
    /// Only relevant when `penalty_enabled` is `true`.
    pub penalty_amount: i128,

    /// Whether a dispute is currently active for this group.
    /// When `true`, payouts are blocked until the dispute is resolved.
    pub dispute_active: bool,

    /// Optional display name for the group (up to 50 characters).
    /// `None` if the creator did not provide a name.
    pub name: Option<soroban_sdk::String>,

    /// Optional human-readable description for the group (up to 500 characters).
    /// `None` if the creator did not provide a description.
    pub description: Option<soroban_sdk::String>,

    /// Optional image URL for the group avatar or banner.
    /// `None` if the creator did not provide an image URL.
    pub image_url: Option<soroban_sdk::String>,

    /// Whether this group has been archived by its creator.
    ///
    /// Archiving is only allowed after the group reaches a terminal state
    /// (Completed or Cancelled). Archived groups are excluded from the default
    /// `list_groups()` results and are only visible via `list_archived_groups()`.
    /// This reduces active storage scan costs and improves query performance.
    pub archived: bool,

    /// How the payout recipient is selected each cycle.
    /// Defaults to `PayoutOrder::Sequential` (join-order rotation).
    /// See [`crate::payout::PayoutOrder`] for available strategies.
    pub payout_order: crate::payout::PayoutOrder,

    /// Reentrancy guard: true while a payout is being executed for this group.
    /// Prevents concurrent or recursive calls to execute_payout.
    pub payout_in_progress: bool,
}
impl Group {
    /// Creates a new Group with validation.
    ///
    /// # Arguments
    /// * `env` - Soroban environment
    /// * `id` - Unique group identifier
    /// * `creator` - Address of the group creator
    /// * `contribution_amount` - Amount each member contributes per cycle (in stroops)
    /// * `cycle_duration` - Duration of each cycle in seconds
    /// * `max_members` - Maximum number of members allowed
    /// * `min_members` - Minimum number of members required to activate the group
    /// * `created_at` - Creation timestamp
    /// * `grace_period_seconds` - Grace period after deadline before marking a miss (max 604800)
    ///
    /// # Panics
    /// Panics if validation constraints are violated:
    /// - contribution_amount must be > 0
    /// - cycle_duration must be > 0
    /// - max_members must be >= 2
    /// - min_members must be >= 2
    /// - min_members must be <= max_members
    /// - grace_period_seconds must be <= 604800 (7 days)
    pub fn new(
        env: &Env,
        id: u64,
        creator: Address,
        contribution_amount: i128,
        cycle_duration: u64,
        max_members: u32,
        min_members: u32,
        created_at: u64,
        grace_period_seconds: u64,
    ) -> Self {
        Self::new_with_penalty(
            env,
            id,
            creator,
            contribution_amount,
            cycle_duration,
            max_members,
            min_members,
            created_at,
            grace_period_seconds,
            false,
            0,
        )
    }

    /// Creates a new Group with penalty configuration.
    ///
    /// Extends [`Group::new`] with explicit penalty settings. All validation
    /// from `new` applies; additionally:
    ///
    /// # Arguments
    /// * `penalty_enabled` - Whether missed-contribution penalties are active
    /// * `penalty_amount`  - Fixed penalty in stroops; 0 means percentage-based
    ///
    /// All other arguments are identical to [`Group::new`].
    pub fn new_with_penalty(
        env: &Env,
        id: u64,
        creator: Address,
        contribution_amount: i128,
        cycle_duration: u64,
        max_members: u32,
        min_members: u32,
        created_at: u64,
        grace_period_seconds: u64,
        penalty_enabled: bool,
        penalty_amount: i128,
    ) -> Self {
        // Validate contribution amount
        assert!(
            contribution_amount > 0,
            "contribution_amount must be greater than 0"
        );

        // Validate cycle duration
        assert!(cycle_duration > 0, "cycle_duration must be greater than 0");

        // Validate max members (minimum 2 for a meaningful ROSCA)
        assert!(max_members >= 2, "max_members must be at least 2");

        // Validate min members (minimum 2 for a meaningful ROSCA)
        assert!(min_members >= 2, "min_members must be at least 2");

        // Validate min_members <= max_members
        assert!(
            min_members <= max_members,
            "min_members must be less than or equal to max_members"
        );

        // Validate grace period (max 7 days)
        assert!(
            grace_period_seconds <= 604800,
            "grace_period_seconds must not exceed 604800 (7 days)"
        );

        Self {
            id,
            creator,
            contribution_amount,
            cycle_duration,
            max_members,
            min_members,
            member_count: 0,
            current_cycle: 0,
            is_active: true,
            status: GroupStatus::Active,
            created_at,
            started: false,
            started_at: 0,
            require_contribution_proof: false,
            allow_dynamic_contributions: false,
            grace_period_seconds,
            invitation_only: false,
            reward_pool: 0,
            paused: false,
            penalty_enabled,
            penalty_amount,
            dispute_active: false,
            name: None,
            description: None,
            image_url: None,
            archived: false,
            payout_order: crate::payout::PayoutOrder::Sequential,
            payout_in_progress: false,
        }
    }
    /// Checks if the group has completed all cycles.
    ///
    /// Returns `true` when `current_cycle >= max_members` (all payout slots
    /// exhausted) or when `status` has been explicitly set to `Completed`.
    pub fn is_complete(&self) -> bool {
        self.current_cycle >= self.max_members || self.status == GroupStatus::Completed
    }

    /// Marks the group as completed.
    /// This should be called after verifying all payouts have been made.
    /// Emits a GroupEvent::Completed event.
    ///
    /// # Arguments
    /// * `env` - Soroban environment for event emission
    ///
    /// # Panics
    /// Panics if the group is already complete.
    pub fn complete(&mut self, env: &soroban_sdk::Env) {
        assert!(!self.is_complete(), "group is already complete");
        self.status = GroupStatus::Completed;
        self.is_active = false;

        // Emit completion event
        Self::emit_completed_event(env, self.id);
    }

    /// Emits a GroupEvent::Completed event.
    ///
    /// # Arguments
    /// * `env` - Soroban environment
    /// * `group_id` - The ID of the completed group
    fn emit_completed_event(env: &soroban_sdk::Env, group_id: u64) {
        env.events().publish(
            (soroban_sdk::Symbol::new(env, "group_completed"),),
            group_id,
        );
    }

    /// Advances to the next cycle.
    /// Should be called after a successful payout.
    /// Emits a GroupEvent::Completed event when the group becomes complete.
    ///
    /// # Arguments
    /// * `env` - Soroban environment for event emission
    ///
    /// # Panics
    /// Panics if the group is already complete or if the cycle counter would overflow.
    pub fn advance_cycle(&mut self, env: &soroban_sdk::Env) {
        assert!(!self.is_complete(), "group is already complete");
        // Use checked_add to prevent silent overflow on the cycle counter.
        // In practice max_members is capped at MAX_MEMBERS (20), so overflow is
        // unreachable in production, but we guard it explicitly per invariant #12.
        self.current_cycle = self
            .current_cycle
            .checked_add(1)
            // INVARIANT: max_members <= MAX_MEMBERS (20), so u32 overflow is unreachable
            .expect("cycle counter overflow");

        // Mark as complete if we've reached the final cycle
        // Deactivate if we've reached the final cycle
        if self.is_complete() {
            self.status = GroupStatus::Completed;
            self.is_active = false;

            // Emit completion event
            Self::emit_completed_event(env, self.id);
        }
    }

    /// Deactivates the group, preventing further contributions.
    ///
    /// Sets `is_active` to `false` without changing `status`. This is used
    /// internally when the group completes or is paused. To fully pause the
    /// group (blocking payouts too), set `status = GroupStatus::Paused` instead.
    pub fn deactivate(&mut self) {
        self.is_active = false;
    }

    /// Reactivates the group if it's not complete.
    ///
    /// # Panics
    /// Panics if attempting to reactivate a completed group.
    pub fn reactivate(&mut self) {
        assert!(!self.is_complete(), "cannot reactivate a completed group");
        self.is_active = true;
        self.status = GroupStatus::Active;
    }

    /// Activates the group (starts the first cycle) once minimum members have joined.
    ///
    /// # Arguments
    /// * `timestamp` - Current timestamp when activation occurs
    ///
    /// # Panics
    /// Panics if:
    /// - Group has already been started
    /// - Minimum member count has not been reached
    pub fn activate(&mut self, timestamp: u64) {
        // Check if already started
        assert!(!self.started, "group has already been started");

        // Check if minimum members have joined
        assert!(
            self.member_count >= self.min_members,
            "minimum members ({}) required to activate, currently have {}",
            self.min_members,
            self.member_count
        );

        self.started = true;
        self.started_at = timestamp;
    }

    /// Checks if the group has met the minimum member requirement for activation.
    ///
    /// Returns `true` when the group has not yet been started and the current
    /// `member_count` is at least `min_members`.
    pub fn can_activate(&self) -> bool {
        !self.started && self.member_count >= self.min_members
    }

    /// Calculates the total pool amount for a cycle.
    /// This is the amount distributed to the recipient each cycle.
    /// Returns None on overflow.
    pub fn total_pool_amount(&self) -> i128 {
        self.contribution_amount
            .checked_mul(self.max_members as i128)
            // INVARIANT: contribution_amount and max_members are validated at group creation
            // (contribution_amount > 0, max_members <= MAX_MEMBERS=20); overflow is unreachable
            .expect("pool amount overflow")
    }

    /// Checked variant — returns None instead of panicking on overflow.
    pub fn checked_total_pool_amount(&self) -> Option<i128> {
        self.contribution_amount
            .checked_mul(self.max_members as i128)
    }

    /// Validates that the group configuration is internally consistent.
    ///
    /// Returns `true` when all of the following hold:
    /// - `contribution_amount > 0`
    /// - `cycle_duration > 0`
    /// - `max_members >= 2`
    /// - `min_members >= 2`
    /// - `min_members <= max_members`
    /// - `current_cycle <= max_members`
    pub fn validate(&self) -> bool {
        self.contribution_amount > 0
            && self.cycle_duration > 0
            && self.max_members >= 2
            && self.min_members >= 2
            && self.min_members <= self.max_members
            && self.current_cycle <= self.max_members
    }

    /// Adds a member to the group by incrementing `member_count`.
    ///
    /// The caller is responsible for also appending the member's `Address` to
    /// the `GROUP_MEMBERS_{id}` storage list and verifying that
    /// `member_count < max_members` before calling this method.
    ///
    /// # Panics
    /// Panics if `member_count` would overflow `u32`. In practice this is
    /// unreachable because `max_members` is capped at `MAX_MEMBERS` (20), but
    /// the check is here as an explicit safety invariant.
    pub fn add_member(&mut self) {
        self.member_count = self
            .member_count
            .checked_add(1)
            // INVARIANT: join_group checks member_count < max_members before calling add_member;
            // max_members <= MAX_MEMBERS (20), so u32 overflow is unreachable
            .expect("member_count overflow");
    }

    /// Returns `true` if the group is currently paused.
    ///
    /// A group is considered paused when either the `paused` flag is set
    /// (creator-initiated soft pause) or `status == GroupStatus::Paused`
    /// (formal state-machine pause). Both conditions block contributions
    /// and payouts.
    pub fn is_paused(&self) -> bool {
        self.paused || self.status == GroupStatus::Paused
    }
}

// ─── Test helpers ─────────────────────────────────────────────────────────────

#[cfg(test)]
impl Group {
    /// Test-only constructor with the legacy 8-argument signature (no `Env`).
    ///
    /// Many unit tests were written before `Group::new` required an `&Env`
    /// parameter.  This shim keeps them compiling without changing every call
    /// site.  New tests should use `Group::new(&env, ...)` directly.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn new_legacy(
        id: u64,
        creator: soroban_sdk::Address,
        contribution_amount: i128,
        cycle_duration: u64,
        max_members: u32,
        min_members: u32,
        created_at: u64,
        grace_period_seconds: u64,
    ) -> Self {
        let env = soroban_sdk::Env::default();
        Self::new(
            &env,
            id,
            creator,
            contribution_amount,
            cycle_duration,
            max_members,
            min_members,
            created_at,
            grace_period_seconds,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{testutils::Address as _, Address, Env};

    fn make_group(env: &Env, max_members: u32, grace_period_seconds: u64) -> Group {
        let creator = Address::generate(env);
        Group::new_legacy(
            1,
            creator,
            10_000_000,
            604800,
            max_members,
            2,
            1234567890,
            grace_period_seconds,
        )
    }

    #[test]
    fn test_group_creation() {
        let env = Env::default();
        let creator = Address::generate(&env);

        let group = Group::new_legacy(
            1,
            creator.clone(),
            10_000_000, // 1 XLM
            604800,     // 1 week
            5,          // 5 members
            2,          // 2 min members
            1234567890,
            0, // no grace period
        );

        assert_eq!(group.id, 1);
        assert_eq!(group.creator, creator);
        assert_eq!(group.contribution_amount, 10_000_000);
        assert_eq!(group.cycle_duration, 604800);
        assert_eq!(group.max_members, 5);
        assert_eq!(group.min_members, 2);
        assert_eq!(group.member_count, 0);
        assert_eq!(group.current_cycle, 0);

        assert_eq!(group.created_at, 1234567890);
        assert_eq!(group.grace_period_seconds, 0);
    }

    #[test]
    fn test_group_creation_with_grace_period() {
        let env = Env::default();
        let group = make_group(&env, 5, 3600);
        assert_eq!(group.grace_period_seconds, 3600);
    }

    #[test]
    #[should_panic(expected = "grace_period_seconds must not exceed 604800 (7 days)")]
    fn test_invalid_grace_period() {
        let env = Env::default();
        let creator = Address::generate(&env);
        Group::new_legacy(1, creator, 10_000_000, 604800, 5, 2, 1234567890, 604801);
    }

    #[test]
    #[should_panic(expected = "min_members must be at least 2")]
    fn test_invalid_min_members() {
        let env = Env::default();
        let creator = Address::generate(&env);
        Group::new_legacy(1, creator, 10_000_000, 604800, 5, 1, 1234567890, 0);
    }

    #[test]
    #[should_panic(expected = "min_members must be less than or equal to max_members")]
    fn test_min_members_greater_than_max() {
        let env = Env::default();
        let creator = Address::generate(&env);
        Group::new_legacy(1, creator, 10_000_000, 604800, 3, 5, 1234567890, 0);
    }

    #[test]
    #[should_panic(expected = "contribution_amount must be greater than 0")]
    fn test_invalid_contribution_amount() {
        let env = Env::default();
        let creator = Address::generate(&env);

        Group::new_legacy(1, creator, 0, 604800, 5, 2, 1234567890);
    }

    #[test]
    #[should_panic(expected = "cycle_duration must be greater than 0")]
    fn test_invalid_cycle_duration() {
        let env = Env::default();
        let creator = Address::generate(&env);

        Group::new_legacy(1, creator, 10_000_000, 0, 5, 2, 1234567890);
    }

    #[test]
    #[should_panic(expected = "max_members must be at least 2")]
    fn test_invalid_max_members() {
        let env = Env::default();
        let creator = Address::generate(&env);

        Group::new_legacy(1, creator, 10_000_000, 604800, 1, 2, 1234567890);
    }

    #[test]
    fn test_is_complete() {
        let env = Env::default();
        let creator = Address::generate(&env);

        let mut group = Group::new_legacy(1, creator, 10_000_000, 604800, 3, 2, 1234567890);

        assert!(!group.is_complete());
        group.current_cycle = 2;
        assert!(!group.is_complete());
        group.current_cycle = 3;
        assert!(group.is_complete());
    }

    #[test]
    fn test_advance_cycle() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);

        assert_eq!(group.current_cycle, 0);
        assert!(group.is_active);
        assert_eq!(group.status, GroupStatus::Active);

        group.advance_cycle(&env);
        assert_eq!(group.current_cycle, 1);
        assert!(group.is_active);

        group.advance_cycle(&env);
        assert_eq!(group.current_cycle, 2);
        assert!(group.is_active);

        group.advance_cycle(&env);
        assert_eq!(group.current_cycle, 3);
        assert!(!group.is_active);
        assert_eq!(group.status, GroupStatus::Completed);
    }

    #[test]
    #[should_panic(expected = "group is already complete")]
    fn test_advance_cycle_when_complete() {
        let env = Env::default();
        let mut group = make_group(&env, 2, 0);
        group.current_cycle = 2;

        group.advance_cycle(&env); // Should panic
    }

    #[test]
    fn test_deactivate_reactivate() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);

        assert!(group.is_active);
        group.deactivate();
        assert!(!group.is_active);
        assert_eq!(group.status, GroupStatus::Active); // Status remains Active when just deactivated

        group.reactivate();
        assert!(group.is_active);
        assert_eq!(group.status, GroupStatus::Active);
    }

    #[test]
    fn test_complete_group() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);

        assert_eq!(group.status, GroupStatus::Active);
        assert!(!group.is_complete());

        group.complete(&env);

        assert_eq!(group.status, GroupStatus::Completed);
        assert!(!group.is_active);
        assert!(group.is_complete());
    }

    #[test]
    #[should_panic(expected = "group is already complete")]
    fn test_complete_already_complete_group() {
        let env = Env::default();
        let mut group = make_group(&env, 2, 0);
        group.current_cycle = 2;
        group.complete(&env);
    }

    #[test]
    fn test_is_complete_with_status() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);

        assert!(!group.is_complete());
        group.status = GroupStatus::Completed;
        assert!(group.is_complete());
    }

    #[test]
    fn test_complete_after_all_cycles() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);

        group.advance_cycle(&env);
        group.advance_cycle(&env);
        group.advance_cycle(&env);

        assert!(group.is_complete());
        assert_eq!(group.status, GroupStatus::Completed);
        assert!(!group.is_active);
    }

    #[test]
    #[should_panic(expected = "cannot reactivate a completed group")]
    fn test_reactivate_completed_group() {
        let env = Env::default();
        let mut group = make_group(&env, 2, 0);
        group.current_cycle = 2;
        group.reactivate();
    }

    #[test]
    fn test_total_pool_amount() {
        let env = Env::default();
        let group = make_group(&env, 5, 0);
        assert_eq!(group.total_pool_amount(), 50_000_000);
    }

    #[test]
    fn test_validate() {
        let env = Env::default();
        let group = make_group(&env, 5, 0);
        assert!(group.validate());
    }

    // GroupStatus tests
    #[test]
    fn test_group_status_transitions() {
        assert!(GroupStatus::Pending.can_transition_to(&GroupStatus::Active));
        assert!(GroupStatus::Pending.can_transition_to(&GroupStatus::Cancelled));
        assert!(!GroupStatus::Pending.can_transition_to(&GroupStatus::Paused));
        assert!(!GroupStatus::Pending.can_transition_to(&GroupStatus::Completed));

        assert!(GroupStatus::Active.can_transition_to(&GroupStatus::Paused));
        assert!(GroupStatus::Active.can_transition_to(&GroupStatus::Completed));
        assert!(GroupStatus::Active.can_transition_to(&GroupStatus::Cancelled));
        assert!(!GroupStatus::Active.can_transition_to(&GroupStatus::Pending));

        assert!(GroupStatus::Paused.can_transition_to(&GroupStatus::Active));
        assert!(GroupStatus::Paused.can_transition_to(&GroupStatus::Cancelled));
        assert!(!GroupStatus::Paused.can_transition_to(&GroupStatus::Pending));
        assert!(!GroupStatus::Paused.can_transition_to(&GroupStatus::Completed));

        assert!(!GroupStatus::Completed.can_transition_to(&GroupStatus::Active));
        assert!(!GroupStatus::Completed.can_transition_to(&GroupStatus::Pending));
        assert!(!GroupStatus::Completed.can_transition_to(&GroupStatus::Paused));
        assert!(!GroupStatus::Completed.can_transition_to(&GroupStatus::Cancelled));

        assert!(!GroupStatus::Cancelled.can_transition_to(&GroupStatus::Active));
        assert!(!GroupStatus::Cancelled.can_transition_to(&GroupStatus::Pending));
        assert!(!GroupStatus::Cancelled.can_transition_to(&GroupStatus::Paused));
        assert!(!GroupStatus::Cancelled.can_transition_to(&GroupStatus::Completed));

        assert!(GroupStatus::Pending.can_transition_to(&GroupStatus::Pending));
        assert!(GroupStatus::Active.can_transition_to(&GroupStatus::Active));
        assert!(GroupStatus::Paused.can_transition_to(&GroupStatus::Paused));
        assert!(GroupStatus::Completed.can_transition_to(&GroupStatus::Completed));
        assert!(GroupStatus::Cancelled.can_transition_to(&GroupStatus::Cancelled));
    }

    #[test]
    fn test_group_status_accepts_contributions() {
        assert!(!GroupStatus::Pending.accepts_contributions());
        assert!(GroupStatus::Active.accepts_contributions());
        assert!(!GroupStatus::Paused.accepts_contributions());
        assert!(!GroupStatus::Completed.accepts_contributions());
        assert!(!GroupStatus::Cancelled.accepts_contributions());
    }

    #[test]
    fn test_group_status_can_process_payouts() {
        assert!(!GroupStatus::Pending.can_process_payouts());
        assert!(GroupStatus::Active.can_process_payouts());
        assert!(!GroupStatus::Paused.can_process_payouts());
        assert!(!GroupStatus::Completed.can_process_payouts());
        assert!(!GroupStatus::Cancelled.can_process_payouts());
    }

    #[test]
    fn test_group_status_is_terminal() {
        assert!(!GroupStatus::Pending.is_terminal());
        assert!(!GroupStatus::Active.is_terminal());
        assert!(!GroupStatus::Paused.is_terminal());
        assert!(GroupStatus::Completed.is_terminal());
        assert!(GroupStatus::Cancelled.is_terminal());
    }

    // is_paused tests
    #[test]
    fn test_is_paused_false_on_active_group() {
        let env = Env::default();
        let group = make_group(&env, 3, 0);
        // Newly created group: paused=false, status=Active
        assert!(!group.is_paused());
    }

    #[test]
    fn test_is_paused_true_when_paused_flag_set() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);
        group.paused = true;
        assert!(group.is_paused());
    }

    #[test]
    fn test_is_paused_true_when_status_paused() {
        let env = Env::default();
        let mut group = make_group(&env, 3, 0);
        group.status = GroupStatus::Paused;
        assert!(group.is_paused());
    }

    #[test]
    fn test_total_pool_amount_no_overflow() {
        let env = Env::default();
        let creator = Address::generate(&env);
        // max_members=20, contribution_amount=100_000_000 → 2_000_000_000 < i128::MAX
        let g = Group::new_legacy(1, creator, 100_000_000, 604800, 20, 2, 0);
        assert_eq!(g.total_pool_amount(), 2_000_000_000);
    }
}
