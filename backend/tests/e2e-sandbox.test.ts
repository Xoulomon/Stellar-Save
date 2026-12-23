/**
 * Unit tests for the E2E sandbox ledger (Issue #2273 support code in
 * tests/e2e/support/sandbox.ts): contribution → payout arithmetic,
 * rotation order, and guard rails. The browser specs exercise the same
 * flows through the UI; these tests pin the ledger math without a browser.
 */
import { SandboxState } from '../../tests/e2e/support/sandbox';

const ALICE = 'GABC1234567890ABCDEF';
const BOB = 'GDEF0987654321FEDCBA';
const CAROL = 'GXYZ1111222233334444';

describe('SandboxState ledger', () => {
  function threeMemberGroup() {
    const state = new SandboxState();
    const groupId = state.createGroup(
      { name: 'Circle', contributionAmount: 50, maxMembers: 3 },
      ALICE,
    );
    state.joinGroup(groupId, BOB);
    state.joinGroup(groupId, CAROL);
    return { state, groupId };
  }

  it('tracks pool and member balances across contributions', () => {
    const { state, groupId } = threeMemberGroup();

    state.contribute(groupId, ALICE, 50);
    state.contribute(groupId, BOB, 50);

    expect(state.poolBalance(groupId)).toBe(100);
    expect(state.memberBalance(groupId, ALICE)).toBe(-50);
    expect(state.memberBalance(groupId, BOB)).toBe(-50);
    expect(state.memberBalance(groupId, CAROL)).toBe(0);
    expect(state.currentCycle(groupId)).toBe(1);
  });

  it('pays the full pool to members in joining order, cycle by cycle', () => {
    const { state, groupId } = threeMemberGroup();
    for (const member of [ALICE, BOB, CAROL]) state.contribute(groupId, member, 50);

    expect(state.executePayout(groupId)).toMatchObject({
      recipientAddress: ALICE,
      amount: 150,
      cycle: 1,
    });
    expect(state.poolBalance(groupId)).toBe(0);
    expect(state.memberBalance(groupId, ALICE)).toBe(100);
    expect(state.currentCycle(groupId)).toBe(2);

    for (const member of [ALICE, BOB, CAROL]) state.contribute(groupId, member, 50);
    expect(state.executePayout(groupId).recipientAddress).toBe(BOB);
    expect(state.memberBalance(groupId, BOB)).toBe(50);
    expect(state.payoutHistory(groupId).map((p) => p.cycle)).toEqual([1, 2]);
  });

  it('rejects non-members, non-positive amounts, over-joining and unknown groups', () => {
    const { state, groupId } = threeMemberGroup();

    expect(() => state.contribute(groupId, 'GOUTSIDER', 50)).toThrow(/not a member/);
    expect(() => state.contribute(groupId, ALICE, 0)).toThrow(/positive/);
    expect(() => state.joinGroup(groupId, 'GFOURTH')).toThrow(/full/);
    expect(() => state.poolBalance('no-such-group')).toThrow(/unknown sandbox group/);
  });

  it('joining twice is a no-op (idempotent membership)', () => {
    const { state, groupId } = threeMemberGroup();
    state.joinGroup(groupId, BOB);
    expect(state.membersOf(groupId)).toEqual([ALICE, BOB, CAROL]);
  });
});
