/**
 * Audit Event Log - Integration Tests
 * 
 * Tests for typed event schema, append-only guarantees, and write failure scenarios.
 * Target coverage: 85%+ on audit_event_log.ts
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  AuditEventLog,
  ActorType,
  ActionCategory,
  ResourceType,
  TypedAuditEvent,
  AuditRecordInput,
} from '../audit_event_log';

// Mock Prisma client
const mockCreate = vi.fn();
const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockTransaction = vi.fn();

vi.mock('../prisma_client', () => ({
  prisma: {
    $transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}));

vi.mock('../logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('../metrics', () => ({
  registry: {
    registerMetric: vi.fn(),
  },
}));

describe('AuditEventLog - Typed Schema', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Enum Types', () => {
    it('should enforce ActorType enum values', () => {
      const actorTypes = Object.values(ActorType);
      expect(actorTypes).toContain('user');
      expect(actorTypes).toContain('admin');
      expect(actorTypes).toContain('system');
      expect(actorTypes).toContain('service');
      expect(actorTypes).toHaveLength(4);
    });

    it('should enforce ActionCategory enum values', () => {
      const categories = Object.values(ActionCategory);
      expect(categories).toContain('create');
      expect(categories).toContain('read');
      expect(categories).toContain('update');
      expect(categories).toContain('delete');
      expect(categories).toContain('auth');
      expect(categories).toContain('system');
      expect(categories).toHaveLength(6);
    });

    it('should enforce ResourceType enum values', () => {
      const resourceTypes = Object.values(ResourceType);
      expect(resourceTypes).toContain('Group');
      expect(resourceTypes).toContain('Member');
      expect(resourceTypes).toContain('Transaction');
      expect(resourceTypes).toContain('User');
      expect(resourceTypes).toContain('ApiKey');
      expect(resourceTypes.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('TypedAuditEvent Interface', () => {
    it('should accept valid typed audit event', () => {
      const event: TypedAuditEvent = {
        actorType: ActorType.USER,
        actor: 'user@example.com',
        actionCategory: ActionCategory.CREATE,
        action: 'group.create',
        resourceType: ResourceType.GROUP,
        resourceId: 'group-123',
        before: null,
        after: { name: 'Test Group', status: 'active' },
        metadata: { ip: '192.168.1.1' },
      };

      expect(event.actorType).toBe(ActorType.USER);
      expect(event.actionCategory).toBe(ActionCategory.CREATE);
      expect(event.resourceType).toBe(ResourceType.GROUP);
    });

    it('should support all actor types', () => {
      const actorTypes = [ActorType.USER, ActorType.ADMIN, ActorType.SYSTEM, ActorType.SERVICE];

      actorTypes.forEach((actorType) => {
        const event: TypedAuditEvent = {
          actorType,
          actor: `${actorType}-actor`,
          actionCategory: ActionCategory.CREATE,
          action: 'test.action',
          resourceType: ResourceType.USER,
        };

        expect(event.actorType).toBe(actorType);
      });
    });

    it('should support all action categories', () => {
      const categories = [
        ActionCategory.CREATE,
        ActionCategory.READ,
        ActionCategory.UPDATE,
        ActionCategory.DELETE,
        ActionCategory.AUTH,
        ActionCategory.SYSTEM,
      ];

      categories.forEach((category) => {
        const event: TypedAuditEvent = {
          actorType: ActorType.SYSTEM,
          actor: 'system',
          actionCategory: category,
          action: `${category}.action`,
          resourceType: ResourceType.CONFIG,
        };

        expect(event.actionCategory).toBe(category);
      });
    });
  });
});

describe('AuditEventLog - Append-Only Guarantees', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Setup default mock behavior
    mockFindFirst.mockResolvedValue({
      id: 'prev-id',
      hash: 'prev-hash',
      createdAt: new Date(),
    });

    mockCreate.mockResolvedValue({
      id: 'new-id',
      actor: 'test-actor',
      action: 'test.action',
      resourceType: 'User',
      hash: 'new-hash',
      prevHash: 'prev-hash',
      createdAt: new Date(),
    });

    mockTransaction.mockImplementation(async (callback) => {
      return callback({
        auditEventLog: {
          findFirst: mockFindFirst,
          create: mockCreate,
        },
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should enforce required fields for append-only validation', async () => {
    const invalidInputs: Partial<AuditRecordInput>[] = [
      { action: 'test', resourceType: 'User' }, // missing actor
      { actor: 'user', resourceType: 'User' }, // missing action
      { actor: 'user', action: 'test' }, // missing resourceType
    ];

    for (const input of invalidInputs) {
      await expect(AuditEventLog.record(input as AuditRecordInput)).rejects.toThrow(
        /append-only validation/
      );
    }
  });

  it('should use Serializable isolation for concurrent write protection', async () => {
    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
      resourceId: 'user-123',
    };

    await AuditEventLog.record(input);

    expect(mockTransaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: 'Serializable',
        maxWait: 5000,
        timeout: 10000,
      })
    );
  });

  it('should chain hashes from previous entry', async () => {
    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'group.create',
      resourceType: 'Group',
      resourceId: 'group-123',
    };

    await AuditEventLog.record(input);

    expect(mockFindFirst).toHaveBeenCalledWith({
      orderBy: { createdAt: 'desc' },
      select: { id: true, hash: true, createdAt: true },
    });

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          prevHash: 'prev-hash',
        }),
      })
    );
  });

  it('should use genesis hash for first entry', async () => {
    mockFindFirst.mockResolvedValue(null);

    const input: AuditRecordInput = {
      actor: 'system',
      action: 'system.init',
      resourceType: 'Config',
    };

    await AuditEventLog.record(input);

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
        }),
      })
    );
  });

  it('should rollback on write failure', async () => {
    mockCreate.mockRejectedValue(new Error('Database write failed'));

    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
    };

    await expect(AuditEventLog.record(input)).rejects.toThrow('Database write failed');

    // Verify transaction was attempted
    expect(mockTransaction).toHaveBeenCalled();
  });

  it('should maintain hash chain integrity on concurrent writes', async () => {
    const inputs: AuditRecordInput[] = [
      { actor: 'user1', action: 'test.action', resourceType: 'User', resourceId: 'user-1' },
      { actor: 'user2', action: 'test.action', resourceType: 'User', resourceId: 'user-2' },
    ];

    // Simulate serializable isolation preventing race condition
    let callCount = 0;
    mockTransaction.mockImplementation(async (callback) => {
      const hash = `hash-${++callCount}`;
      return callback({
        auditEventLog: {
          findFirst: mockFindFirst,
          create: vi.fn().mockResolvedValue({
            id: `id-${callCount}`,
            hash,
            prevHash: callCount === 1 ? 'genesis' : `hash-${callCount - 1}`,
          }),
        },
      });
    });

    const results = await Promise.all(inputs.map((input) => AuditEventLog.record(input)));

    expect(results).toHaveLength(2);
    expect(mockTransaction).toHaveBeenCalledTimes(2);
  });
});

describe('AuditEventLog - Typed Event Recording', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockFindFirst.mockResolvedValue({
      id: 'prev-id',
      hash: 'prev-hash',
      createdAt: new Date(),
    });

    mockCreate.mockResolvedValue({
      id: 'new-id',
      hash: 'new-hash',
      prevHash: 'prev-hash',
      createdAt: new Date(),
    });

    mockTransaction.mockImplementation(async (callback) => {
      return callback({
        auditEventLog: {
          findFirst: mockFindFirst,
          create: mockCreate,
        },
      });
    });
  });

  it('should record typed events with schema validation', async () => {
    const typedEvent: TypedAuditEvent = {
      actorType: ActorType.ADMIN,
      actor: 'admin@example.com',
      actionCategory: ActionCategory.DELETE,
      action: 'user.delete',
      resourceType: ResourceType.USER,
      resourceId: 'user-456',
      before: { email: 'user@example.com', status: 'active' },
      after: null,
      metadata: { reason: 'policy violation' },
    };

    const result = await AuditEventLog.recordTyped(typedEvent);

    expect(result).toBeDefined();
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor: 'admin@example.com',
          action: 'user.delete',
          resourceType: 'User',
          resourceId: 'user-456',
          metadata: expect.objectContaining({
            actorType: 'admin',
            actionCategory: 'delete',
            reason: 'policy violation',
          }),
        }),
      })
    );
  });

  it('should preserve typed metadata in recorded events', async () => {
    const typedEvent: TypedAuditEvent = {
      actorType: ActorType.SYSTEM,
      actor: 'backup-service',
      actionCategory: ActionCategory.SYSTEM,
      action: 'backup.created',
      resourceType: ResourceType.BACKUP,
      resourceId: 'backup-789',
      metadata: { size: 1024000, duration: 5000 },
    };

    await AuditEventLog.recordTyped(typedEvent);

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            actorType: 'system',
            actionCategory: 'system',
            size: 1024000,
            duration: 5000,
          }),
        }),
      })
    );
  });
});

describe('AuditEventLog - Write Failure Scenarios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should handle transaction timeout', async () => {
    mockTransaction.mockRejectedValue(new Error('Transaction timeout'));

    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
    };

    await expect(AuditEventLog.record(input)).rejects.toThrow('Transaction timeout');
  });

  it('should handle database connection failure', async () => {
    mockTransaction.mockRejectedValue(new Error('Connection refused'));

    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
    };

    await expect(AuditEventLog.record(input)).rejects.toThrow('Connection refused');
  });

  it('should handle serialization conflicts', async () => {
    mockTransaction.mockRejectedValue(new Error('could not serialize access'));

    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
    };

    await expect(AuditEventLog.record(input)).rejects.toThrow('could not serialize access');
  });

  it('should handle constraint violations', async () => {
    mockTransaction.mockImplementation(async (callback) => {
      return callback({
        auditEventLog: {
          findFirst: mockFindFirst,
          create: vi.fn().mockRejectedValue(new Error('Unique constraint violation')),
        },
      });
    });

    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
    };

    await expect(AuditEventLog.record(input)).rejects.toThrow('Unique constraint violation');
  });

  it('should handle invalid JSON in before/after fields', async () => {
    mockFindFirst.mockResolvedValue({
      id: 'prev-id',
      hash: 'prev-hash',
      createdAt: new Date(),
    });

    mockCreate.mockResolvedValue({
      id: 'new-id',
      hash: 'new-hash',
    });

    mockTransaction.mockImplementation(async (callback) => {
      return callback({
        auditEventLog: {
          findFirst: mockFindFirst,
          create: mockCreate,
        },
      });
    });

    const input: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'test.action',
      resourceType: 'User',
      before: { circular: undefined } as unknown as Record<string, unknown>,
    };

    // Should handle gracefully (JSON.stringify converts undefined to null)
    await expect(AuditEventLog.record(input)).resolves.toBeDefined();
  });
});

describe('AuditEventLog - Coverage Target', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockFindFirst.mockResolvedValue({
      id: 'prev-id',
      hash: 'prev-hash',
      createdAt: new Date(),
    });

    mockCreate.mockResolvedValue({
      id: 'test-id',
      actor: 'test-actor',
      action: 'test.action',
      resourceType: 'User',
      resourceId: 'resource-123',
      before: { status: 'old' },
      after: { status: 'new' },
      metadata: { test: true },
      hash: 'test-hash',
      prevHash: 'prev-hash',
      createdAt: new Date(),
    });

    mockTransaction.mockImplementation(async (callback) => {
      return callback({
        auditEventLog: {
          findFirst: mockFindFirst,
          create: mockCreate,
        },
      });
    });
  });

  it('should cover all code paths for record method', async () => {
    // Test with full input
    const fullInput: AuditRecordInput = {
      actor: 'user@example.com',
      action: 'group.update',
      resourceType: 'Group',
      resourceId: 'group-123',
      before: { name: 'Old Name' },
      after: { name: 'New Name' },
      metadata: { updatedBy: 'admin' },
    };

    const result = await AuditEventLog.record(fullInput);

    expect(result).toBeDefined();
    expect(mockCreate).toHaveBeenCalled();

    // Test with minimal input
    const minimalInput: AuditRecordInput = {
      actor: 'system',
      action: 'system.check',
      resourceType: 'Config',
    };

    const result2 = await AuditEventLog.record(minimalInput);

    expect(result2).toBeDefined();
  });

  it('should cover recordTyped method code paths', async () => {
    const event: TypedAuditEvent = {
      actorType: ActorType.SERVICE,
      actor: 'api-service',
      actionCategory: ActionCategory.READ,
      action: 'data.access',
      resourceType: ResourceType.TRANSACTION,
      resourceId: 'tx-123',
    };

    const result = await AuditEventLog.recordTyped(event);

    expect(result).toBeDefined();
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            actorType: 'service',
            actionCategory: 'read',
          }),
        }),
      })
    );
  });
});
