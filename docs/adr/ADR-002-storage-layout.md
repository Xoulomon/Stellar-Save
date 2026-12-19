# ADR-002: Smart Contract Storage Layout and Key Design

**Status**: Accepted  
**Date**: 2024  
**Context**: Stellar-Save smart contracts require efficient on-chain storage for groups, members, and transactions  
**Decision**: Use hierarchical storage keys with deterministic naming to enable efficient queries and upgrades  
**Consequences**: Predictable storage patterns; easier contract upgrades; gas-efficient lookups

## Problem

Soroban smart contracts have limited storage capacity. We need to:
- Store groups, members, and contribution history
- Support efficient lookups (group by ID, member by address, etc.)
- Design keys that survive contract upgrades
- Minimize storage bloat from redundant data

## Decision

Implement a hierarchical key structure:

### Key Design Principles

1. **Deterministic Naming**: Key derivation should be reproducible
   - `group:{id}` → group metadata
   - `group:{id}:member:{address}` → member status in group
   - `group:{id}:cycle:{cycle_number}` → cycle status

2. **Layered Storage**:
   - Instance storage: Global configuration, counters
   - Persistent storage: Groups, members, contributions, payouts
   - Temporary storage: Transaction cache (optional)

3. **Avoid Redundancy**:
   - Single source of truth for each data point
   - Computed fields derived from stored data
   - No denormalization unless necessary for performance

### Storage Schema

#### Instance Storage (Global)
```
admin: Address                              // Contract admin
active_groups_count: u32                    // Total active groups
total_volume: i128                          // Total volume processed
protocol_version: u32                       // For upgrades
```

#### Persistent Storage (Groups)

```
group:{group_id}:info
  ├─ id: u64
  ├─ creator: Address
  ├─ created_at: u64
  ├─ contribution_amount: i128
  ├─ cycle_duration_secs: u32
  ├─ max_members: u32
  ├─ status: GroupStatus (ACTIVE, COMPLETED, ARCHIVED)
  └─ total_members: u32

group:{group_id}:members
  ├─ member:{address}:joined_at: u64
  ├─ member:{address}:status: MemberStatus
  ├─ member:{address}:total_contributed: i128
  └─ member:{address}:payout_received: bool

group:{group_id}:cycles
  ├─ cycle:{n}:contributions_received: u32
  ├─ cycle:{n}:current_recipient: Address
  ├─ cycle:{n}:payout_executed: bool
  └─ cycle:{n}:last_contribution_time: u64

group:{group_id}:queue
  └─ [Address, Address, ...] (rotation queue)

group:{group_id}:escrow
  └─ balance: i128
```

#### Persistent Storage (Indexing)

```
owner:{address}:groups
  └─ [group_id, ...] (groups owned by address)

member:{address}:groups
  └─ [group_id, ...] (groups user is member of)
```

### Storage Access Patterns

**Get group info**: `storage.get("group:{id}:info")`

**Add member**: 
```
storage.set("group:{id}:members:member:{addr}:joined_at", now)
storage.set("group:{id}:members:member:{addr}:status", ACTIVE)
```

**Record contribution**:
```
cycle = current_cycle(group)
members = storage.get("group:{id}:members")
members[contributor][:total_contributed] += amount
storage.set("group:{id}:cycles:cycle:{n}:contributions_received", count + 1)
```

**Execute payout**:
```
recipient = storage.get("group:{id}:queue")[0]
escrow_balance = storage.get("group:{id}:escrow:balance")
// Transfer from escrow to recipient
storage.set("group:{id}:queue", rotate_queue(...))
storage.set("group:{id}:cycles:cycle:{n}:payout_executed", true)
```

## TTL (Time-To-Live) Management

Soroban requires TTL specification for persistent storage to manage blockchain footprint.

- **Groups/Members**: 1 year (groups may run for months or years)
- **Cycles**: 3 months (old cycles not needed after completion)
- **Transactions**: 1 month (for auditing recent transactions)

Recommend extending TTL on each access to keep active groups indefinitely.

## Upgrade Considerations

The hierarchical key design enables:
1. **Field additions**: New keys don't break existing storage
2. **Data migrations**: Scripts can iterate known key patterns
3. **Version tracking**: Store `protocol_version` for conditional logic

Example migration from v1 to v2:
```rust
if storage.get("protocol_version") == 1 {
    // Load old keys
    // Transform to new schema
    // Update protocol_version to 2
}
```

## Gas Optimization

- **Batch operations**: Multiple lookups in single transaction
- **Lazy evaluation**: Don't load full history unless needed
- **Incremental updates**: Only write changed fields

## Examples

### Create Group
```
group_id = next_group_id()
storage.set("group:{id}:info", group_info)
storage.set("group:{id}:queue", [])
storage.set("group:{id}:escrow:balance", 0)
```

### Join Group
```
storage.set("group:{id}:members:member:{addr}:joined_at", now)
storage.set("group:{id}:queue", [..., addr])
```

### Contribute
```
cycle = current_cycle(group)
storage.set("group:{id}:members:member:{addr}:total_contributed", new_total)
storage.set("group:{id}:cycles:cycle:{n}:contributions_received", count + 1)
```

## Related Decisions

- **ADR-001**: Rotating savings groups model
- **ADR-003**: Upgrade path utilizing deterministic keys

## References

- [Soroban Storage Documentation](https://developers.stellar.org/docs/learn/storing-data)
- [Storage Module](../contracts/stellar-save/src/storage.rs)
- [Storage Layout Tests](../contracts/stellar-save/tests/storage_tests.rs)
