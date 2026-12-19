# API Client Migration Guide

## Overview

This guide explains how to migrate from ad-hoc `fetch()` calls to the centralized `httpClient` with typed responses.

The new centralized API client provides:
- **Type safety** - Fully typed request/response handling
- **Error normalization** - Consistent error handling and mapping
- **Automatic retries** - Transient failure recovery
- **Logging** - Request/response debugging
- **MSW support** - Easy mocking in tests

---

## Before: Ad-hoc Fetch

```typescript
// ❌ Ad-hoc fetch - no type safety, error handling inconsistent
export async function fetchGroups() {
  try {
    const response = await fetch('/api/groups');
    if (!response.ok) throw new Error('Failed to fetch groups');
    const json = await response.json();
    return json.data;
  } catch (error) {
    console.error('Error fetching groups:', error);
    throw error;
  }
}

// ❌ Inconsistent error handling
export async function fetchGroup(id: string) {
  const response = await fetch(`/api/groups/${id}`);
  return response.json(); // No error checking!
}

// ❌ Manual auth handling
export async function createGroup(group: GroupData) {
  const token = localStorage.getItem('auth_token');
  const response = await fetch('/api/groups', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`, // Repeated in every call
    },
    body: JSON.stringify(group),
  });
  return response.json();
}
```

---

## After: Centralized httpClient

```typescript
import { httpClient } from '../services/httpClient';
import type { Group, GroupDetail, GroupData } from '../types/group';

// ✅ Typed responses
export async function fetchGroups(): Promise<Group[]> {
  return httpClient.get<Group[]>('/api/groups');
}

// ✅ Automatic error handling
export async function fetchGroup(id: string): Promise<GroupDetail> {
  return httpClient.get<GroupDetail>(`/api/groups/${id}`);
}

// ✅ Automatic auth handling with one flag
export async function createGroup(group: GroupData): Promise<Group> {
  return httpClient.post<Group>('/api/groups', {
    body: group,
    authenticated: true, // That's it!
  });
}

// ✅ Automatic retries for transient failures
export async function updateGroup(id: string, data: Partial<GroupData>): Promise<Group> {
  return httpClient.put<Group>(`/api/groups/${id}`, {
    body: data,
    authenticated: true,
    retries: 3, // Built-in retry logic
  });
}

// ✅ Clear error handling
export async function deleteGroup(id: string): Promise<void> {
  try {
    await httpClient.delete(`/api/groups/${id}`, { authenticated: true });
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 404) {
        console.error('Group not found');
      } else if (error.status === 403) {
        console.error('Not authorized to delete this group');
      } else {
        console.error(`Error deleting group: ${error.message}`);
      }
    }
    throw error;
  }
}
```

---

## HTTP Client API Reference

### Basic Methods

```typescript
// GET request
const groups = await httpClient.get<Group[]>('/api/groups');

// POST request
const created = await httpClient.post<Group>('/api/groups', {
  body: { name: 'My Group' }
});

// PUT request (full replacement)
const updated = await httpClient.put<Group>('/api/groups/123', {
  body: { name: 'Updated Name' }
});

// PATCH request (partial update)
const patched = await httpClient.patch<Group>('/api/groups/123', {
  body: { description: 'New description' }
});

// DELETE request
await httpClient.delete('/api/groups/123');
```

### Request Options

```typescript
interface HttpClientOptions {
  // HTTP method (auto-set by helper methods)
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

  // Request body (automatically serialized to JSON)
  body?: unknown;

  // Add Authorization header with token from localStorage
  authenticated?: boolean;

  // Number of retries for transient failures (default: 3)
  retries?: number;

  // Request timeout in milliseconds (default: 30000)
  timeout?: number;

  // Additional custom headers
  headers?: Record<string, string>;

  // HTTP statuses that should return null instead of throwing
  acceptedStatuses?: number[];

  // localStorage key for auth token (default: 'auth_token')
  tokenKey?: string;
}
```

### Error Handling

```typescript
import { httpClient, HttpError } from '../services/httpClient';

try {
  await httpClient.get('/api/groups/123');
} catch (error) {
  if (error instanceof HttpError) {
    console.error(`Error: ${error.code}`);
    console.error(`Status: ${error.status}`);
    console.error(`Message: ${error.message}`);
    console.error(`Details:`, error.details);
  }
}
```

**Common error codes:**

| Code | Meaning |
|------|---------|
| `UNAUTHENTICATED` | Missing/invalid auth token |
| `UNAUTHORIZED` | Not permitted to access resource |
| `FORBIDDEN` | Access denied |
| `NOT_FOUND` | Resource does not exist |
| `BAD_REQUEST` | Invalid request parameters |
| `VALIDATION_ERROR` | Input validation failed |
| `CONFLICT` | Request conflicts with existing state |
| `RATE_LIMITED` | Too many requests (429) |
| `NETWORK_ERROR` | Network/CORS issue |
| `REQUEST_TIMEOUT` | Request exceeded timeout |
| `INTERNAL_SERVER_ERROR` | Server error (500) |
| `SERVICE_UNAVAILABLE` | Service temporarily unavailable (503) |

---

## Migration Steps

### 1. Identify all fetch calls

```bash
cd frontend/src
grep -r "fetch(" --include="*.ts" --include="*.tsx" | grep -v "node_modules"
```

### 2. Create API wrapper functions

For each API endpoint, create a function in `src/services/` or `src/utils/`:

```typescript
// src/services/groupService.ts
import { httpClient } from './httpClient';
import type { Group } from '../types/group';

export async function fetchGroups(): Promise<Group[]> {
  return httpClient.get<Group[]>('/api/groups');
}

export async function fetchGroup(id: string): Promise<Group> {
  return httpClient.get<Group>(`/api/groups/${id}`);
}
```

### 3. Update component imports

```typescript
// Before
import { fetchGroups } from '../utils/api';

// After
import { fetchGroups } from '../services/groupService';
```

### 4. Update error handling in components

```typescript
import { HttpError } from '../services/httpClient';

export function GroupList() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchGroups()
      .then(setGroups)
      .catch((err) => {
        if (err instanceof HttpError) {
          setError(err.message);
        } else {
          setError('An unexpected error occurred');
        }
      });
  }, []);

  if (error) return <div>Error: {error}</div>;
  // ...
}
```

---

## Testing with MSW (Mock Service Worker)

The centralized client is designed to work seamlessly with MSW:

```typescript
import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { httpClient } from '../services/httpClient';

const server = setupServer(
  http.get('/api/groups', () => {
    return HttpResponse.json({
      data: [
        { id: '1', name: 'Group 1' },
        { id: '2', name: 'Group 2' },
      ],
    });
  })
);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('fetchGroups', () => {
  it('should fetch groups', async () => {
    const groups = await httpClient.get('/api/groups');
    expect(groups).toHaveLength(2);
  });

  it('should handle errors', async () => {
    server.use(
      http.get('/api/groups', () => {
        return HttpResponse.json(
          {
            data: null,
            errors: [{ code: 'SERVER_ERROR', message: 'Internal server error' }],
          },
          { status: 500 }
        );
      })
    );

    expect(() => httpClient.get('/api/groups')).rejects.toThrow('Internal server error');
  });
});
```

---

## Best Practices

1. **Keep API functions simple** - Wrapper functions should only handle API calls, not business logic
2. **Use TypeScript types** - Define clear request/response types
3. **Group by domain** - Keep related API functions together (e.g., `groupService.ts`, `payoutService.ts`)
4. **Handle errors gracefully** - Components should catch `HttpError` and display user-friendly messages
5. **Retry transient failures** - Use `retries` option for critical requests
6. **Mock in tests** - Always mock external API calls using MSW
7. **Document error cases** - Document which error codes each function can throw

---

## Migration Checklist

- [ ] Identify all `fetch()` calls in codebase
- [ ] Create API wrapper functions in `src/services/`
- [ ] Add TypeScript types for requests/responses
- [ ] Update component imports and error handling
- [ ] Add MSW mock handlers for tests
- [ ] Run tests to ensure mocks work correctly
- [ ] Update component tests to use MSW
- [ ] Remove ad-hoc `fetch()` calls
- [ ] Review for consistency in error handling
- [ ] Update documentation

---

## Performance Considerations

- **Retries add latency** - Use retries only for non-critical operations
- **Timeouts prevent hanging** - Default 30s is reasonable, adjust if needed
- **Connection pooling** - Browsers handle this automatically via fetch API
- **Response caching** - Consider caching responses in components or state management

## See Also

- [MSW Documentation](https://mswjs.io/)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/)
- [Fetch API Docs](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API)
