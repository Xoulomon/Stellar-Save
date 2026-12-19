# Architectural Decision Records (ADRs)

This directory contains Architectural Decision Records (ADRs) for Stellar-Save. ADRs document significant architectural decisions with their context, rationale, and consequences.

## ADR Index

| ADR | Title | Status | Date |
|-----|-------|--------|------|
| [ADR-001](./ADR-001-rotating-savings-groups.md) | Rotating Savings Groups (ROSCA) Architecture | Accepted | 2024 |
| [ADR-002](./ADR-002-storage-layout.md) | Storage Layout and Key Design | Accepted | 2024 |
| [ADR-003](./ADR-003-upgrade-path.md) | Contract Upgrade Path and Versioning | Accepted | 2024 |

## Why ADRs?

Architectural decisions in blockchain projects have long-term consequences:
- **Immutable data**: Stored contracts are permanent until upgrade
- **Team communication**: Developers need to understand historical decisions
- **Future decisions**: New ADRs depend on understanding previous decisions
- **Maintainability**: ADRs make the codebase easier to understand and modify

ADRs provide:
- **Context**: Why was this decision made?
- **Rationale**: What alternatives were considered?
- **Consequences**: What are the trade-offs?
- **Examples**: How is this implemented?

## How to Use ADRs

### Proposing a New ADR

1. Copy the [ADR-TEMPLATE.md](./ADR-TEMPLATE.md)
2. Name it `ADR-NNN-title-of-decision.md` (where NNN is the next number)
3. Fill in all sections
4. Open a pull request for discussion
5. Update this README when accepted

### Reading ADRs

Start with the index above, then:
1. Read the Summary section first
2. Understand the Problem
3. Review the Decision
4. Check Related Decisions for context
5. See Examples for practical implementation

### Referencing ADRs

When making decisions in code:
- Reference relevant ADRs in comments
- Link to ADRs in PRs when they affect architecture
- Use ADRs to guide new feature design

Example:
```rust
// See ADR-002: Storage Layout for why we use this key structure
let key = format!("group:{}:members", group_id);
```

## Decision Statuses

- **Proposed**: Suggested but not yet accepted
- **Accepted**: Consensus reached, implementation in progress or complete
- **Deprecated**: No longer used, superseded by newer ADR
- **Superseded**: Replaced by a newer decision

## ADR Guidelines

- **Keep it focused**: One decision per ADR
- **Be concrete**: Provide code examples
- **Consider alternatives**: Explain why other approaches were rejected
- **Think long-term**: Consider implications for future changes
- **Document trade-offs**: Be honest about consequences

## References

- [ADR GitHub Template](https://github.com/joelparkerhenderson/architecture_decision_record)
- [ADR Best Practices](https://adr.github.io/)
- [Stellar Documentation](https://developers.stellar.org/)
- [Soroban Smart Contracts](https://soroban.stellar.org/)

## Related Documents

- [Architecture Overview](../architecture.md)
- [Storage Layout](../storage-layout.md)
- [Contract Reference](../contract-reference.md)
- [Threat Model](../threat-model.md)
