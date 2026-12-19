# Stellar-Save Smart Contract Public Interface Reference

This document describes the public functions, arguments, errors, and events of the Stellar-Save smart contract.

## Table of Contents

1. [Overview](#overview)
2. [Public Functions](#public-functions)
3. [Data Types](#data-types)
4. [Events](#events)
5. [Error Codes](#error-codes)
6. [Rustdoc Examples](#rustdoc-examples)
7. [Generated Documentation](#generated-documentation)

## Overview

The Stellar-Save contract provides a Rotating Savings and Credit Association (ROSCA) on Soroban. All public functions are gated by authentication and validation.

**Contract Interactions:**
- Functions are invoked via Soroban contract invocation
- All amounts are in stroops (1 XLM = 10,000,000 stroops)
- Addresses are Stellar account addresses
- Errors are returned as `Result` types

## Public Functions

### Group Management

#### `create_group(env: Env, creator: Address, contribution_amount: i128, cycle_duration_secs: u32, max_members: u32) -> u64`

Creates a new rotating savings group.

**Parameters:**
- `env` (Env): Soroban environment
- `creator` (Address): Address of the group creator (must be authenticated)
- `contribution_amount` (i128): Amount each member contributes per cycle (in stroops)
- `cycle_duration_secs` (u32): Duration of each cycle in seconds
- `max_members` (u32): Maximum number of members allowed in the group

**Returns:** `u64` - Group ID (used for subsequent operations)

**Errors:**
- `InvalidContributionAmount` - Contribution amount must be positive
- `InvalidCycleDuration` - Cycle duration must be at least 60 seconds
- `InvalidMaxMembers` - Max members must be between 1 and 100
- `Unauthorized` - Creator must authenticate

**Example:**
```rust
// Create a group with 100 XLM (~1,000,000,000 stroops) contributions, weekly cycles, max 5 members
let group_id = contract.create_group(
    &env,
    &creator_address,
    1_000_000_000,      // 100 XLM in stroops
    604_800,            // 1 week in seconds
    5,                  // max 5 members
)?;
println!("Created group {}", group_id);
```

#### `get_group(env: Env, group_id: u64) -> Result<Group, Error>`

Retrieves group information.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group to retrieve

**Returns:** `Group` struct containing:
```rust
pub struct Group {
    pub id: u64,
    pub creator: Address,
    pub contribution_amount: i128,
    pub cycle_duration_secs: u32,
    pub max_members: u32,
    pub current_members: u32,
    pub status: GroupStatus,
    pub created_at: u64,
    pub current_cycle: u32,
    pub total_contributed: i128,
    pub total_paid_out: i128,
}
```

**Errors:**
- `GroupNotFound` - Group does not exist

**Example:**
```rust
let group = contract.get_group(&env, 1)?;
println!("Group creator: {}", group.creator);
println!("Contribution: {} stroops", group.contribution_amount);
println!("Status: {:?}", group.status);
```

#### `list_groups(env: Env, limit: u32, offset: u32) -> Result<Vec<Group>, Error>`

Lists all groups with pagination.

**Parameters:**
- `env` (Env): Soroban environment
- `limit` (u32): Maximum number of groups to return (max 100)
- `offset` (u32): Number of groups to skip

**Returns:** `Vec<Group>` - Array of group structs

**Errors:**
- `InvalidPaginationParams` - Limit must be 1-100

**Example:**
```rust
let groups = contract.list_groups(&env, 10, 0)?;
for group in groups.iter() {
    println!("Group {}: {} members", group.id, group.current_members);
}
```

### Membership

#### `join_group(env: Env, group_id: u64, member: Address) -> Result<(), Error>`

Adds a member to a group.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group to join
- `member` (Address): Address of the member (must be authenticated)

**Returns:** `()` on success

**Errors:**
- `GroupNotFound` - Group does not exist
- `GroupFull` - Group has reached max members
- `AlreadyMember` - Member is already in the group
- `GroupCompleted` - Cannot join completed group
- `Unauthorized` - Member must authenticate

**Example:**
```rust
contract.join_group(&env, 1, &member_address)?;
println!("Member added to group");
```

#### `leave_group(env: Env, group_id: u64, member: Address) -> Result<(), Error>`

Removes a member from a group.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group to leave
- `member` (Address): Address of the member (must be authenticated)

**Returns:** `()` on success

**Errors:**
- `GroupNotFound` - Group does not exist
- `NotMember` - Member is not in the group
- `PendingContribution` - Member has pending contribution this cycle
- `Unauthorized` - Member must authenticate

**Example:**
```rust
contract.leave_group(&env, 1, &member_address)?;
println!("Member removed from group");
```

#### `list_members(env: Env, group_id: u64, limit: u32, offset: u32) -> Result<Vec<Member>, Error>`

Lists all members of a group.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group
- `limit` (u32): Maximum number of members to return
- `offset` (u32): Number of members to skip

**Returns:** `Vec<Member>` - Array of member structs:
```rust
pub struct Member {
    pub address: Address,
    pub joined_at: u64,
    pub total_contributed: i128,
    pub payout_received: bool,
}
```

**Errors:**
- `GroupNotFound` - Group does not exist

**Example:**
```rust
let members = contract.list_members(&env, 1, 10, 0)?;
for member in members.iter() {
    println!("{}: {} stroops contributed", member.address, member.total_contributed);
}
```

#### `is_member(env: Env, group_id: u64, member: Address) -> Result<bool, Error>`

Checks if an address is a member of a group.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group
- `member` (Address): Address to check

**Returns:** `bool` - True if member, false otherwise

**Errors:**
- `GroupNotFound` - Group does not exist

**Example:**
```rust
if contract.is_member(&env, 1, &member_address)? {
    println!("Member is active");
} else {
    println!("Not a member");
}
```

### Contributions

#### `contribute(env: Env, group_id: u64, member: Address, amount: i128) -> Result<(), Error>`

Records a contribution from a member.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group
- `member` (Address): Address of the contributing member (must be authenticated)
- `amount` (i128): Amount to contribute (must equal contribution_amount)

**Returns:** `()` on success

**Errors:**
- `GroupNotFound` - Group does not exist
- `NotMember` - Member is not in the group
- `InvalidContributionAmount` - Amount does not match required contribution
- `AlreadyContributedThisCycle` - Member already contributed this cycle
- `InsufficientBalance` - Member does not have enough balance
- `Unauthorized` - Member must authenticate
- `GroupNotActive` - Group is not in active state

**Example:**
```rust
contract.contribute(&env, 1, &member_address, 1_000_000_000)?;
println!("Contribution recorded");
```

#### `get_contribution_status(env: Env, group_id: u64, cycle_number: u32) -> Result<Vec<(Address, bool)>, Error>`

Gets contribution status for a cycle.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group
- `cycle_number` (u32): Cycle number to check

**Returns:** `Vec<(Address, bool)>` - Array of (member_address, has_contributed)

**Errors:**
- `GroupNotFound` - Group does not exist
- `InvalidCycleNumber` - Cycle number is invalid

**Example:**
```rust
let status = contract.get_contribution_status(&env, 1, 1)?;
for (member, contributed) in status.iter() {
    let status = if *contributed { "✓" } else { "✗" };
    println!("{}: {}", member, status);
}
```

#### `get_contribution_history(env: Env, group_id: u64, member: Address) -> Result<Vec<Contribution>, Error>`

Gets contribution history for a member.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group
- `member` (Address): Address of the member

**Returns:** `Vec<Contribution>` - Array of contributions:
```rust
pub struct Contribution {
    pub cycle_number: u32,
    pub amount: i128,
    pub timestamp: u64,
}
```

**Errors:**
- `GroupNotFound` - Group does not exist
- `NotMember` - Member is not in the group

**Example:**
```rust
let history = contract.get_contribution_history(&env, 1, &member_address)?;
let total: i128 = history.iter().map(|c| c.amount).sum();
println!("Total contributed: {} stroops", total);
```

### Payouts

#### `execute_payout(env: Env, group_id: u64, cycle_number: u32) -> Result<(), Error>`

Executes a payout for a cycle.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group
- `cycle_number` (u32): Cycle to execute payout for

**Returns:** `()` on success

**Errors:**
- `GroupNotFound` - Group does not exist
- `InvalidCycleNumber` - Cycle number is invalid
- `PayoutAlreadyExecuted` - Payout already executed for this cycle
- `IncompleteCycle` - Not all members have contributed this cycle
- `InsufficientFunds` - Escrow has insufficient balance
- `NoNextRecipient` - No next recipient in queue

**Example:**
```rust
contract.execute_payout(&env, 1, 1)?;
println!("Payout executed successfully");
```

#### `get_payout_history(env: Env, group_id: u64) -> Result<Vec<Payout>, Error>`

Gets payout history for a group.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group

**Returns:** `Vec<Payout>` - Array of payouts:
```rust
pub struct Payout {
    pub cycle_number: u32,
    pub recipient: Address,
    pub amount: i128,
    pub timestamp: u64,
}
```

**Errors:**
- `GroupNotFound` - Group does not exist

**Example:**
```rust
let payouts = contract.get_payout_history(&env, 1)?;
for payout in payouts.iter() {
    println!(
        "Cycle {}: {} paid {} stroops",
        payout.cycle_number, payout.recipient, payout.amount
    );
}
```

#### `is_complete(env: Env, group_id: u64) -> Result<bool, Error>`

Checks if all members have received payout.

**Parameters:**
- `env` (Env): Soroban environment
- `group_id` (u64): ID of the group

**Returns:** `bool` - True if all members received payout

**Errors:**
- `GroupNotFound` - Group does not exist

**Example:**
```rust
if contract.is_complete(&env, 1)? {
    println!("Group has completed rotation");
} else {
    println!("Group still rotating");
}
```

## Data Types

### GroupStatus

```rust
pub enum GroupStatus {
    Initialized,    // Group created, waiting for first contribution
    Active,         // Members contributing, payouts executing
    Completed,      // All members received payout
    Archived,       // Group ended or abandoned
}
```

### Member

```rust
pub struct Member {
    pub address: Address,
    pub joined_at: u64,
    pub total_contributed: i128,
    pub payout_received: bool,
}
```

### Contribution

```rust
pub struct Contribution {
    pub cycle_number: u32,
    pub amount: i128,
    pub timestamp: u64,
}
```

### Payout

```rust
pub struct Payout {
    pub cycle_number: u32,
    pub recipient: Address,
    pub amount: i128,
    pub timestamp: u64,
}
```

## Events

Events are emitted for important contract state changes. Applications can subscribe to these for real-time updates.

### GroupCreated

Emitted when a new group is created.

```rust
#[derive(Clone)]
pub struct GroupCreated {
    pub group_id: u64,
    pub creator: Address,
    pub contribution_amount: i128,
    pub max_members: u32,
    pub created_at: u64,
}
```

### MemberJoined

Emitted when a member joins a group.

```rust
#[derive(Clone)]
pub struct MemberJoined {
    pub group_id: u64,
    pub member: Address,
    pub joined_at: u64,
}
```

### ContributionRecorded

Emitted when a contribution is recorded.

```rust
#[derive(Clone)]
pub struct ContributionRecorded {
    pub group_id: u64,
    pub member: Address,
    pub amount: i128,
    pub cycle: u32,
    pub timestamp: u64,
}
```

### PayoutExecuted

Emitted when a payout is executed.

```rust
#[derive(Clone)]
pub struct PayoutExecuted {
    pub group_id: u64,
    pub recipient: Address,
    pub amount: i128,
    pub cycle: u32,
    pub timestamp: u64,
}
```

### GroupCompleted

Emitted when a group completes rotation.

```rust
#[derive(Clone)]
pub struct GroupCompleted {
    pub group_id: u64,
    pub total_members: u32,
    pub total_volume: i128,
    pub completed_at: u64,
}
```

## Error Codes

| Error | Code | Description |
|-------|------|-------------|
| `InvalidContributionAmount` | 1001 | Contribution amount is invalid (zero or negative) |
| `InvalidCycleDuration` | 1002 | Cycle duration is too short (<60 seconds) |
| `InvalidMaxMembers` | 1003 | Max members is invalid (not 1-100) |
| `GroupNotFound` | 2001 | Group does not exist |
| `GroupFull` | 2002 | Group has reached maximum members |
| `AlreadyMember` | 2003 | Address is already a member |
| `GroupCompleted` | 2004 | Group has completed rotation |
| `NotMember` | 2005 | Address is not a member |
| `PendingContribution` | 2006 | Member has unresolved contribution |
| `InvalidContribution` | 3001 | Contribution amount does not match required |
| `AlreadyContributedThisCycle` | 3002 | Member already contributed this cycle |
| `InsufficientBalance` | 3003 | Member does not have enough balance |
| `InvalidCycleNumber` | 3004 | Cycle number is invalid |
| `PayoutAlreadyExecuted` | 4001 | Payout already executed for cycle |
| `IncompleteCycle` | 4002 | Not all members contributed this cycle |
| `InsufficientFunds` | 4003 | Escrow has insufficient balance |
| `NoNextRecipient` | 4004 | No member in rotation queue |
| `GroupNotActive` | 5001 | Group is not in active state |
| `Unauthorized` | 6001 | Caller is not authenticated |
| `InvalidPaginationParams` | 7001 | Pagination parameters are invalid |

## Rustdoc Examples

### View Generated Documentation

Generate and view the Rust documentation:

```bash
# Generate docs
cargo doc --no-deps --open

# Output: target/doc/stellar_save/index.html
```

### Documentation Format

Each function includes rustdoc comments with examples:

```rust
/// Creates a new rotating savings group.
///
/// # Arguments
///
/// * `creator` - The address creating the group
/// * `contribution_amount` - Required contribution per cycle (stroops)
/// * `cycle_duration_secs` - Duration of each cycle
/// * `max_members` - Maximum group size
///
/// # Returns
///
/// Group ID on success, Error otherwise
///
/// # Errors
///
/// Returns error if validation fails
///
/// # Examples
///
/// ```no_run
/// let group_id = contract.create_group(
///     &env,
///     &creator,
///     1_000_000_000,  // 100 XLM
///     604_800,        // 1 week
///     5,
/// )?;
/// ```
pub fn create_group(
    env: Env,
    creator: Address,
    contribution_amount: i128,
    cycle_duration_secs: u32,
    max_members: u32,
) -> Result<u64, Error> {
    // Implementation...
}
```

## Generated Documentation

### Building Documentation

```bash
cargo doc --package stellar-save --no-deps
```

### Documentation Sections

The generated documentation includes:

1. **Module Overview** - Description of the contract
2. **Public Functions** - All public entry points
3. **Structs** - Data type definitions
4. **Enums** - Status and error types
5. **Constants** - Configuration constants
6. **Trait Implementations** - Serialization, etc.

### Accessing Documentation

```bash
# Open in browser
cargo doc --open

# View specific module
# Navigate to: target/doc/stellar_save/

# Or online (once published)
# https://docs.rs/stellar-save/
```

## See Also

- [Architecture](./architecture.md)
- [Storage Layout](./storage-layout.md)
- [API Reference](./API.md)
- [User Guide](./user-guide.md)
