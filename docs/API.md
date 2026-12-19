# Stellar-Save API Reference

This document describes the Stellar-Save external REST API and provides OpenAPI documentation.

## Table of Contents

1. [Overview](#overview)
2. [Authentication](#authentication)
3. [Rate Limiting](#rate-limiting)
4. [Endpoints](#endpoints)
5. [Examples](#examples)
6. [Error Handling](#error-handling)
7. [WebSocket Events](#websocket-events)

## Overview

The Stellar-Save API provides programmatic access to:
- Group creation and management
- Contribution tracking
- Payout execution
- Member information
- Event streaming

**Base URLs**:
- Testnet: `https://api-testnet.stellar-save.example.com/v1`
- Mainnet: `https://api.stellar-save.example.com/v1`
- Localhost: `http://localhost:3000/v1`

**API Version**: v1  
**Content-Type**: `application/json`

## Authentication

### API Key Authentication

API requests require an API key in the Authorization header:

```bash
Authorization: Bearer YOUR_API_KEY_HERE
```

**Generate an API key:**

1. Sign in to the dashboard
2. Go to Settings → API Keys
3. Click "Generate New Key"
4. Copy the key and store securely
5. Use in requests: `Authorization: Bearer sk_test_...`

**Key Types:**
- `sk_test_*` - Testnet key
- `sk_live_*` - Mainnet key

### Wallet Authentication

For contract interactions, users authenticate using Stellar wallets:

```javascript
// Connect wallet (browser)
const wallet = await window.stellar.connect();
const publicKey = wallet.publicKey;

// Sign transaction
const signedTx = await wallet.signTransaction(txEnvelope);
```

## Rate Limiting

API requests are rate-limited to prevent abuse.

### Rate Limits

| Tier | Requests per minute | Requests per day |
|------|---------------------|------------------|
| Free | 10 | 1,000 |
| Pro | 100 | 50,000 |
| Enterprise | Unlimited | Unlimited |

### Rate Limit Headers

Each response includes rate limit information:

```
X-RateLimit-Limit: 10
X-RateLimit-Remaining: 9
X-RateLimit-Reset: 1234567890
```

When rate limited, receive 429 Too Many Requests:

```json
{
  "error": "rate_limit_exceeded",
  "message": "Too many requests. Please try again after 60 seconds",
  "retry_after": 60
}
```

## Endpoints

### Groups

#### List Groups

```
GET /groups?page=1&limit=10&status=active
```

**Query Parameters:**
- `page` (number): Page number for pagination (default: 1)
- `limit` (number): Results per page (default: 10, max: 100)
- `status` (string): Filter by status (active, completed, archived)
- `creator` (string): Filter by creator address

**Response (200 OK):**
```json
{
  "data": [
    {
      "id": "1",
      "creator": "GAAAA...",
      "contribution_amount": "1000000",
      "cycle_duration_secs": 604800,
      "max_members": 5,
      "current_members": 3,
      "status": "active",
      "created_at": "2024-01-15T10:30:00Z",
      "current_cycle": 1,
      "total_contributed": "3000000",
      "total_paid_out": "1000000"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 42,
    "total_pages": 5
  }
}
```

#### Get Group Details

```
GET /groups/:groupId
```

**Response (200 OK):**
```json
{
  "id": "1",
  "creator": "GAAAA...",
  "contribution_amount": "1000000",
  "cycle_duration_secs": 604800,
  "max_members": 5,
  "current_members": 3,
  "status": "active",
  "created_at": "2024-01-15T10:30:00Z",
  "current_cycle": 1,
  "total_contributed": "3000000",
  "total_paid_out": "1000000",
  "members": [
    {
      "address": "GBBB...",
      "joined_at": "2024-01-15T11:00:00Z",
      "total_contributed": "1000000",
      "payout_received": true
    }
  ],
  "rotation_queue": ["GBBB...", "GCCC...", "GDDD..."],
  "contract_id": "CABC...",
  "network": "testnet"
}
```

#### Create Group

```
POST /groups
```

**Request Body:**
```json
{
  "contribution_amount": "1000000",
  "cycle_duration_secs": 604800,
  "max_members": 5
}
```

**Response (201 Created):**
```json
{
  "id": "1",
  "creator": "GAAAA...",
  "contribution_amount": "1000000",
  "cycle_duration_secs": 604800,
  "max_members": 5,
  "status": "initialized",
  "created_at": "2024-01-15T10:30:00Z",
  "contract_address": "CABC..."
}
```

### Membership

#### Join Group

```
POST /groups/:groupId/join
```

**Request Body:**
```json
{
  "member_address": "GBBB..."
}
```

**Response (200 OK):**
```json
{
  "group_id": "1",
  "member_address": "GBBB...",
  "joined_at": "2024-01-15T11:00:00Z",
  "total_contributed": "0",
  "status": "active"
}
```

#### Leave Group

```
POST /groups/:groupId/leave
```

**Request Body:**
```json
{
  "member_address": "GBBB..."
}
```

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Member removed from group"
}
```

#### List Members

```
GET /groups/:groupId/members?page=1&limit=10
```

**Response (200 OK):**
```json
{
  "data": [
    {
      "address": "GBBB...",
      "joined_at": "2024-01-15T11:00:00Z",
      "total_contributed": "1000000",
      "payout_received": true
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 3,
    "total_pages": 1
  }
}
```

### Contributions

#### Record Contribution

```
POST /groups/:groupId/contribute
```

**Request Body:**
```json
{
  "member_address": "GBBB...",
  "amount": "1000000",
  "cycle_number": 1
}
```

**Response (200 OK):**
```json
{
  "id": "contrib_123",
  "group_id": "1",
  "member_address": "GBBB...",
  "amount": "1000000",
  "cycle_number": 1,
  "timestamp": "2024-01-15T12:00:00Z",
  "transaction_hash": "..."
}
```

#### Get Contribution Status

```
GET /groups/:groupId/cycle/:cycleNumber/status
```

**Response (200 OK):**
```json
{
  "cycle_number": 1,
  "group_id": "1",
  "contributions_received": 2,
  "required_contributions": 3,
  "completion_percentage": 67,
  "last_contribution_time": "2024-01-15T12:00:00Z",
  "is_complete": false,
  "members_contributed": ["GBBB...", "GCCC..."],
  "members_pending": ["GDDD..."]
}
```

#### Get Contribution History

```
GET /groups/:groupId/contributions?page=1&limit=20&member=GBBB...
```

**Query Parameters:**
- `page` (number): Page number
- `limit` (number): Results per page
- `member` (string): Filter by member address
- `cycle` (number): Filter by cycle number

**Response (200 OK):**
```json
{
  "data": [
    {
      "id": "contrib_123",
      "cycle_number": 1,
      "member_address": "GBBB...",
      "amount": "1000000",
      "timestamp": "2024-01-15T12:00:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 15,
    "total_pages": 1
  }
}
```

### Payouts

#### Execute Payout

```
POST /groups/:groupId/execute-payout
```

**Request Body:**
```json
{
  "cycle_number": 1
}
```

**Response (200 OK):**
```json
{
  "payout_id": "payout_123",
  "group_id": "1",
  "cycle_number": 1,
  "recipient_address": "GBBB...",
  "amount": "3000000",
  "timestamp": "2024-01-15T14:00:00Z",
  "transaction_hash": "...",
  "status": "completed"
}
```

#### Get Payout History

```
GET /groups/:groupId/payouts?page=1&limit=20
```

**Response (200 OK):**
```json
{
  "data": [
    {
      "payout_id": "payout_123",
      "cycle_number": 1,
      "recipient_address": "GBBB...",
      "amount": "3000000",
      "timestamp": "2024-01-15T14:00:00Z",
      "status": "completed"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "total_pages": 1
  }
}
```

## Examples

### Create a Group and Join (cURL)

```bash
# Create group
GROUP_RESPONSE=$(curl -X POST https://api-testnet.stellar-save.example.com/v1/groups \
  -H "Authorization: Bearer sk_test_abc123" \
  -H "Content-Type: application/json" \
  -d '{
    "contribution_amount": "1000000",
    "cycle_duration_secs": 604800,
    "max_members": 5
  }')

GROUP_ID=$(echo $GROUP_RESPONSE | jq -r '.id')

# Join group
curl -X POST https://api-testnet.stellar-save.example.com/v1/groups/$GROUP_ID/join \
  -H "Authorization: Bearer sk_test_abc123" \
  -H "Content-Type: application/json" \
  -d '{
    "member_address": "GBBB..."
  }'
```

### Contribute (JavaScript/Node.js)

```javascript
const API_KEY = 'sk_test_abc123';
const GROUP_ID = '1';
const MEMBER_ADDRESS = 'GBBB...';
const AMOUNT = '1000000';

async function contribute() {
  const response = await fetch(
    `https://api-testnet.stellar-save.example.com/v1/groups/${GROUP_ID}/contribute`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        member_address: MEMBER_ADDRESS,
        amount: AMOUNT,
        cycle_number: 1,
      }),
    }
  );

  const data = await response.json();
  console.log('Contribution recorded:', data);
}

contribute();
```

### Get Group Status (Python)

```python
import requests

API_KEY = 'sk_test_abc123'
GROUP_ID = '1'

headers = {
    'Authorization': f'Bearer {API_KEY}',
    'Content-Type': 'application/json',
}

response = requests.get(
    f'https://api-testnet.stellar-save.example.com/v1/groups/{GROUP_ID}',
    headers=headers,
)

group = response.json()
print(f"Group {group['id']}:")
print(f"  Status: {group['status']}")
print(f"  Members: {group['current_members']}/{group['max_members']}")
print(f"  Total contributed: {group['total_contributed']}")
```

## Error Handling

### Error Response Format

```json
{
  "error": "invalid_request",
  "message": "Missing required field: contribution_amount",
  "details": {
    "field": "contribution_amount",
    "reason": "required"
  }
}
```

### Common Error Codes

| Status | Error Code | Meaning |
|--------|-----------|---------|
| 400 | invalid_request | Bad request or validation failed |
| 401 | unauthorized | Missing or invalid API key |
| 403 | forbidden | Insufficient permissions |
| 404 | not_found | Resource not found |
| 409 | conflict | Resource already exists or state conflict |
| 429 | rate_limit_exceeded | Too many requests |
| 500 | internal_error | Server error |

### Example Error Responses

**Missing API Key (401):**
```json
{
  "error": "unauthorized",
  "message": "Missing API key. Use Authorization header: Bearer sk_test_..."
}
```

**Invalid Group (404):**
```json
{
  "error": "not_found",
  "message": "Group not found",
  "group_id": "999"
}
```

**Insufficient Balance (409):**
```json
{
  "error": "insufficient_balance",
  "message": "Member does not have enough balance to contribute",
  "required": "1000000",
  "available": "500000"
}
```

## WebSocket Events

Connect to WebSocket for real-time updates:

```javascript
const socket = new WebSocket(
  'wss://api-testnet.stellar-save.example.com/v1/ws',
  ['Authorization', 'Bearer sk_test_abc123']
);

socket.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Event:', data);
};
```

### Event Types

**Contribution Recorded:**
```json
{
  "type": "contribution",
  "group_id": "1",
  "member": "GBBB...",
  "amount": "1000000",
  "cycle": 1,
  "timestamp": "2024-01-15T12:00:00Z"
}
```

**Payout Executed:**
```json
{
  "type": "payout",
  "group_id": "1",
  "recipient": "GBBB...",
  "amount": "3000000",
  "cycle": 1,
  "timestamp": "2024-01-15T14:00:00Z"
}
```

**Member Joined:**
```json
{
  "type": "member_joined",
  "group_id": "1",
  "member": "GBBB...",
  "timestamp": "2024-01-15T11:00:00Z"
}
```

## See Also

- [Smart Contract Reference](./contract-reference.md)
- [Architecture](./architecture.md)
- [User Guide](./user-guide.md)
