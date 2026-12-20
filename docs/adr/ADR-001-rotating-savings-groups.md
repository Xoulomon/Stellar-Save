# ADR-001: Rotating Savings Groups (ROSCA) Architecture

**Status**: Accepted  
**Date**: 2024  
**Context**: Stellar-Save implements a Rotating Savings and Credit Association (ROSCA) on Soroban  
**Decision**: Design a rotating savings model where members contribute equally and receive payouts in rotation  
**Consequences**: Transparent, trustless member rotations; on-chain group management; event-driven payout execution

## Problem

Traditional ROSCA systems rely on a trusted coordinator to:
- Track contributions
- Manage member rotations
- Execute payouts fairly
- Prevent fraud

This introduces central points of failure and trust requirements incompatible with blockchain principles.

## Decision

Implement a decentralized ROSCA model where:

1. **Groups**: Members form a group with:
   - Fixed contribution amount per cycle
   - Cycle duration (weekly, monthly, etc.)
   - Maximum member count
   - Rotating payout queue

2. **Contributions**: Each cycle, members contribute their fixed amount to an escrow pool

3. **Rotation**: Payout recipients are determined by:
   - Initial payout queue order (set at group creation or first contribution)
   - Queue rotates after each successful payout
   - Next member in queue receives payout when all contribute

4. **Verification**: Smart contract ensures:
   - All members contribute exactly the required amount
   - Only active members can contribute
   - Payouts occur only when group is ready
   - Contribution and payout history is immutable

## Rationale

This approach:
- **Eliminates trust**: Smart contract enforces rules automatically
- **Maintains fairness**: Rotation is deterministic and verifiable
- **Scales efficiently**: Multiple groups can run in parallel
- **Enables automation**: Payouts trigger without manual coordination
- **Provides auditability**: All transactions recorded on-chain

## Implementation Details

### Group State Machine

```
INITIALIZED → ACTIVE → COMPLETED
    ↓          ↓
  ERROR    ARCHIVED
```

- **INITIALIZED**: Group created, waiting for first cycle
- **ACTIVE**: Contributions accepted, payouts executing
- **COMPLETED**: All members received payout, group completed
- **ARCHIVED**: Group ended or abandoned

### Contribution Tracking

Each member has:
- `total_contributed`: Cumulative contributions
- `contribution_history`: Array of cycle-wise contributions
- `payout_received`: Whether member received payout in current cycle

### Rotation Queue

- Members added to queue at group join
- Queue shuffled (or ordered by join time) initially
- After each payout, next member moves to front
- Current recipient tracked to prevent duplicate payouts

## Verification

Groups maintain cycle state to verify readiness for payout:
- Current cycle number
- Contributions received in current cycle
- Timestamp of last contribution
- Minimum contributions needed to trigger payout

Payout only executes when:
```
contributions_this_cycle >= required_contributions
```

## Examples

### Single-Member Group (Edge Case)
- Member contributes once per cycle
- Receives own contribution back
- Useful for locking funds, testing

### Two-Member Group
- Member A and B agree on weekly contributions
- Week 1: Both contribute → A receives pot
- Week 2: Both contribute → B receives pot
- Week 3: Cycle repeats

### Five-Member Group
- Members contribute $100/month
- Month 1: All contribute → Member 1 receives $500
- Month 2: All contribute → Member 2 receives $500
- ...and so on until all have received

## Related Decisions

- **ADR-002**: Storage layout for groups and contributions
- **ADR-003**: Upgrade path for contract evolution
- **ADR-004**: Event emission strategy for off-chain indexing

## References

- [ROSCA Wikipedia](https://en.wikipedia.org/wiki/Rotating_savings_and_credit_association)
- [Group Contract Code](../contracts/stellar-save/src/group.rs)
- [Payout Executor](../contracts/stellar-save/src/payout_executor.rs)
