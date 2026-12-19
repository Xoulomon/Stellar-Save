# ADR-003: Contract Upgrade Path and Versioning Strategy

**Status**: Accepted  
**Date**: 2024  
**Context**: Stellar-Save contracts may require updates after deployment for bug fixes, features, and improvements  
**Decision**: Implement versioned upgrades with backward-compatible storage layout and migration logic  
**Consequences**: Contracts can be upgraded without data loss; deterministic migration path; version tracking enabled

## Problem

Smart contracts in production cannot be easily upgraded. We need a strategy that:
- Preserves state during upgrades
- Maintains backward compatibility
- Tracks contract version for conditional logic
- Enables rollback if needed
- Communicates changes to users

## Decision

Implement a versioned upgrade strategy with these components:

### Version Tracking

Store contract version in persistent storage:
```
protocol_version: u32              // Current protocol version
previous_versions: Vec<u32>        // History of versions
last_upgrade_time: u64             // When contract was last upgraded
upgrade_in_progress: bool          // Safety flag during migration
```

### Version Numbering

- **Major**: Breaking changes (rarely done, may need new contract)
- **Minor**: New features, non-breaking storage additions
- **Patch**: Bug fixes, gas optimizations

Format: `MAJOR.MINOR.PATCH` → Single u32: `MAJOR*1000 + MINOR*100 + PATCH`

Example: v1.2.3 → `1 * 1000 + 2 * 100 + 3 = 1203`

### Upgrade Mechanism

1. **Admin deploys new contract code** (new WASM hash)
2. **Runs migration entrypoint** if version changed
3. **System validates** no data corruption
4. **Rollback available** if admin reverts WASM hash

### Storage Migration

For each upgrade, provide migration logic:

```rust
pub fn migrate_v1_to_v2(env: &Env) {
    let current_version: u32 = storage::get_protocol_version(env);
    if current_version != 1 {
        return; // Already migrated
    }
    
    // 1. Load all groups from v1 storage
    let groups = storage::get_all_groups_v1(env);
    
    // 2. Transform data to v2 schema
    for group in groups {
        let v2_group = transform_group_v1_to_v2(group);
        storage::set_group_v2(env, v2_group);
    }
    
    // 3. Mark migration complete
    storage::set_protocol_version(env, 2);
    env.events().publish(("protocol", "upgraded"), 2);
}
```

## Upgrade Strategy: v0 → v1

### Breaking Changes
- None (first version)

### New Features
- Initial group management
- Member contributions
- Payout execution
- Event emission

### Storage Schema
- Version 1 of key structure (see ADR-002)

## Upgrade Strategy: v1 → v2 (Hypothetical)

### New Features
- Support for multiple tokens (not just XLM)
- Partial contributions (members can contribute less)
- Group pause mechanism

### Storage Changes
1. **Add new fields** (backward compatible):
   - `group:{id}:token_id: Address` (defaults to XLM)
   - `group:{id}:allow_partial: bool`
   - `group:{id}:paused: bool`

2. **Transformation**:
   - Set all existing groups to `token_id = XLM`
   - Set `allow_partial = false`
   - Set `paused = false`

### Migration Steps
```rust
pub fn migrate_v1_to_v2(env: &Env) {
    // 1. Iterate all existing groups
    let group_ids = storage::get_all_group_ids(env);
    for group_id in group_ids {
        let mut group = storage::get_group(env, group_id);
        // 2. Set new fields to defaults
        group.token_id = xlm_token_address();
        group.allow_partial = false;
        group.paused = false;
        // 3. Save updated group
        storage::set_group(env, group);
    }
    
    // 4. Update protocol version
    storage::set_protocol_version(env, 2);
}
```

## Upgrade Verification

After migration, run checks:

```rust
pub fn verify_upgrade(env: &Env) -> Result<(), Error> {
    // 1. All groups still exist
    let group_ids = storage::get_all_group_ids(env);
    for group_id in group_ids {
        storage::get_group(env, group_id)?;  // Verify not corrupted
    }
    
    // 2. All members still linked to groups
    let members = storage::get_all_members(env);
    for member in members {
        storage::get_member_groups(env, &member.address)?;
    }
    
    // 3. All transactions still accessible
    let transactions = storage::get_all_transactions(env);
    for tx in transactions {
        storage::get_transaction_detail(env, tx.id)?;
    }
    
    Ok(())
}
```

## Rollback Plan

If upgrade fails:
1. Admin detects issue
2. Calls emergency pause
3. Reverts WASM hash to previous version
4. Contract automatically runs rollback logic
5. Users can withdraw funds
6. Admin prepares fix and redeployment

## Communication Strategy

For each upgrade:
1. **Announcement**: Via social media, newsletter
2. **Documentation**: Updated docs/UPGRADE-{version}.md
3. **Event emission**: Smart contract emits version change event
4. **Off-chain indexing**: Backends track version changes
5. **UI notification**: Frontend alerts users of changes

## Testing Strategy

1. **Unit tests**: Individual migration functions
2. **Integration tests**: Full migration with realistic data
3. **Testnet deployment**: Full upgrade flow on testnet
4. **Staged rollout**: Deploy to subset, monitor, expand

## Related Decisions

- **ADR-002**: Storage layout enables deterministic migrations
- **ADR-001**: ROSCA model defines data to be migrated

## Examples

### Check Contract Version
```rust
let version = storage::get_protocol_version(env);
if version < 2 {
    return Err(UpgradeRequired);
}
```

### Add Conditional Logic by Version
```rust
match storage::get_protocol_version(env) {
    1 => handle_v1_behavior(env),
    2 => handle_v2_behavior(env),
    _ => Err(UnknownVersion),
}
```

### Deprecation Notices
```rust
pub fn old_function_deprecated() -> Result<(), Error> {
    if storage::get_protocol_version(env) >= 3 {
        return Err(FunctionDeprecated);
    }
    // Run old logic only on v1-v2
}
```

## References

- [Soroban Upgrade Documentation](https://developers.stellar.org/docs/learn/storing-data)
- [Contract Upgrade Module](../contracts/stellar-save/src/upgrade.rs)
- Existing upgrades: `docs/UPGRADE-*.md`
