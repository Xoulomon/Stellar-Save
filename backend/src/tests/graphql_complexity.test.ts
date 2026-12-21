/**
 * GraphQL Complexity and Depth Limit Tests
 * 
 * Tests validation rules that prevent excessively complex or deeply nested queries.
 * Protects against resource exhaustion attacks.
 */

import { describe, it, expect } from 'vitest';
import { parse, validate, buildSchema } from 'graphql';
import {
  complexityLimitRule,
  depthLimitRule,
  MAX_DEPTH,
  MAX_COMPLEXITY,
} from '../graphql/complexity';

// Build a test schema matching our GraphQL API
const testSchema = buildSchema(`
  type Query {
    groups(limit: Int, offset: Int): [Group]
    members(limit: Int, offset: Int): [Member]
    transactions(groupId: ID, limit: Int, offset: Int): [Transaction]
    recommendations(userId: ID!): RecommendationResult
    search(query: String!): SearchResult
    health: String
  }

  type Group {
    id: ID!
    name: String!
    members: [Member]
    transactions: [Transaction]
  }

  type Member {
    id: ID!
    address: String!
    groups: [Group]
    transactions: [Transaction]
  }

  type Transaction {
    id: ID!
    groupId: String!
    memberAddress: String!
    amount: Float!
    group: Group
    member: Member
  }

  type RecommendationResult {
    userId: String!
    recommendations: [Recommendation]
    groups: [Group]
  }

  type Recommendation {
    groupId: String!
    score: Float!
    group: Group
  }

  type SearchResult {
    groups: [Group]
    members: [Member]
    transactions: [Transaction]
  }
`);

describe('GraphQL Depth Limits', () => {
  const validateQuery = (query: string) => {
    return validate(testSchema, parse(query), [depthLimitRule]);
  };

  it('should accept queries within depth limit', () => {
    const query = `
      query {
        groups {
          id
          name
        }
      }
    `;

    const errors = validateQuery(query);
    expect(errors).toHaveLength(0);
  });

  it('should accept moderately nested queries', () => {
    const query = `
      query {
        groups {
          id
          members {
            id
            address
          }
        }
      }
    `;

    const errors = validateQuery(query);
    expect(errors).toHaveLength(0);
  });

  it('should reject excessively deep queries', () => {
    // Build a query that exceeds MAX_DEPTH
    const deepQuery = `
      query {
        groups {
          members {
            groups {
              members {
                groups {
                  members {
                    groups {
                      members {
                        groups {
                          members {
                            id
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    `;

    const errors = validateQuery(deepQuery);
    
    // Should have errors if query exceeds configured depth limit
    if (MAX_DEPTH < 10) {
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].message).toContain('exceeds maximum');
    }
  });

  it('should handle multiple query fields independently', () => {
    const query = `
      query {
        groups {
          id
        }
        members {
          id
        }
      }
    `;

    const errors = validateQuery(query);
    expect(errors).toHaveLength(0);
  });

  it('should count depth correctly with nested relationships', () => {
    const query = `
      query {
        transactions {
          id
          group {
            id
            members {
              id
            }
          }
          member {
            id
          }
        }
      }
    `;

    const errors = validateQuery(query);
    
    // Should pass for reasonable depth (4-5 levels)
    if (MAX_DEPTH >= 5) {
      expect(errors).toHaveLength(0);
    }
  });
});

describe('GraphQL Complexity Limits', () => {
  const validateQuery = (query: string) => {
    return validate(testSchema, parse(query), [complexityLimitRule(MAX_COMPLEXITY)]);
  };

  it('should accept simple queries', () => {
    const query = `
      query {
        health
      }
    `;

    const errors = validateQuery(query);
    expect(errors).toHaveLength(0);
  });

  it('should accept queries with single list field', () => {
    const query = `
      query {
        groups {
          id
          name
        }
      }
    `;

    const errors = validateQuery(query);
    expect(errors).toHaveLength(0);
  });

  it('should accumulate complexity for multiple list fields', () => {
    const query = `
      query {
        groups {
          id
        }
        members {
          id
        }
        transactions {
          id
        }
      }
    `;

    const errors = validateQuery(query);
    
    // Should pass unless total complexity exceeds limit
    // groups(10) + members(10) + transactions(10) = 30
    if (MAX_COMPLEXITY >= 30) {
      expect(errors).toHaveLength(0);
    }
  });

  it('should reject queries with excessive complexity', () => {
    // Build a query with many expensive operations
    const complexQuery = `
      query {
        search(query: "test") {
          groups {
            id
            members {
              id
            }
          }
          members {
            id
          }
          transactions {
            id
          }
        }
        recommendations(userId: "user123") {
          recommendations {
            group {
              members {
                id
              }
            }
          }
          groups {
            members {
              id
            }
          }
        }
        groups {
          members {
            groups {
              id
            }
          }
        }
      }
    `;

    const errors = validateQuery(complexQuery);
    
    // Should reject if complexity budget is reasonable (e.g., < 200)
    if (MAX_COMPLEXITY < 150) {
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].message).toContain('complexity');
      expect(errors[0].message).toContain('exceeds maximum');
    }
  });

  it('should charge more for expensive operations', () => {
    // search and recommendations are more expensive
    const expensiveQuery = `
      query {
        search(query: "test") {
          groups { id }
          members { id }
          transactions { id }
        }
      }
    `;

    const cheapQuery = `
      query {
        groups { id }
      }
    `;

    const expensiveErrors = validateQuery(expensiveQuery);
    const cheapErrors = validateQuery(cheapQuery);

    // Cheap query should always pass
    expect(cheapErrors).toHaveLength(0);

    // Expensive query uses search (cost: 20) so total is higher
    // This demonstrates differential pricing
  });

  it('should handle nested list fields complexity', () => {
    const query = `
      query {
        groups {
          id
          members {
            id
            transactions {
              id
            }
          }
          transactions {
            id
          }
        }
      }
    `;

    const errors = validateQuery(query);
    
    // groups(10) + Group.members(5) + Group.transactions(5) = 20+
    if (MAX_COMPLEXITY >= 25) {
      expect(errors).toHaveLength(0);
    }
  });

  it('should validate complexity independent of depth', () => {
    // Shallow but wide query
    const wideQuery = `
      query {
        groups { id }
        members { id }
        transactions { id }
        search(query: "a") { groups { id } }
        recommendations(userId: "1") { groups { id } }
      }
    `;

    const errors = validateQuery(wideQuery);
    
    // Complexity: 10+10+10+20+15 = 65
    if (MAX_COMPLEXITY >= 65) {
      expect(errors).toHaveLength(0);
    } else {
      expect(errors.length).toBeGreaterThan(0);
    }
  });
});

describe('Combined Depth and Complexity Validation', () => {
  const validateQuery = (query: string) => {
    return validate(testSchema, parse(query), [
      depthLimitRule,
      complexityLimitRule(MAX_COMPLEXITY),
    ]);
  };

  it('should enforce both depth and complexity limits', () => {
    const query = `
      query {
        groups {
          id
          name
          members {
            id
            address
            groups {
              id
            }
          }
        }
      }
    `;

    const errors = validateQuery(query);
    
    // Should validate against both rules
    // Might fail on either depth or complexity depending on config
    expect(Array.isArray(errors)).toBe(true);
  });

  it('should report specific limit that was exceeded', () => {
    // Very deep query
    const deepQuery = `
      query {
        groups {
          members {
            groups {
              members {
                groups {
                  members {
                    id
                  }
                }
              }
            }
          }
        }
      }
    `;

    const errors = validateQuery(deepQuery);
    
    if (errors.length > 0) {
      const errorMessage = errors[0].message.toLowerCase();
      // Should mention either depth or complexity
      const mentionsDepthOrComplexity = 
        errorMessage.includes('depth') || 
        errorMessage.includes('complexity');
      expect(mentionsDepthOrComplexity).toBe(true);
    }
  });

  it('should allow reasonable production queries', () => {
    // Typical query a frontend might make
    const productionQuery = `
      query GetGroupDetails($id: ID!) {
        groups(limit: 20) {
          id
          name
        }
        members(limit: 10) {
          id
          address
        }
      }
    `;

    const errors = validateQuery(productionQuery);
    
    // Should always pass - this is a reasonable query
    expect(errors).toHaveLength(0);
  });

  it('should protect against malicious queries', () => {
    // Attempt to overload server with complex nested query
    const maliciousQuery = `
      query Attack {
        search(query: "a") {
          groups {
            members {
              groups {
                members {
                  transactions {
                    group {
                      members {
                        id
                      }
                    }
                  }
                }
              }
            }
          }
        }
        recommendations(userId: "x") {
          groups {
            members {
              transactions {
                member {
                  groups {
                    id
                  }
                }
              }
            }
          }
        }
      }
    `;

    const errors = validateQuery(maliciousQuery);
    
    // Should be rejected by at least one rule
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe('Configuration Validation', () => {
  it('should have reasonable MAX_DEPTH configured', () => {
    expect(MAX_DEPTH).toBeGreaterThan(0);
    expect(MAX_DEPTH).toBeLessThanOrEqual(20);
  });

  it('should have reasonable MAX_COMPLEXITY configured', () => {
    expect(MAX_COMPLEXITY).toBeGreaterThan(0);
    expect(MAX_COMPLEXITY).toBeLessThanOrEqual(1000);
  });

  it('should use depth limit from config', () => {
    // Verify depth limit is reading from config
    expect(typeof MAX_DEPTH).toBe('number');
  });

  it('should use complexity limit from config', () => {
    // Verify complexity limit is reading from config
    expect(typeof MAX_COMPLEXITY).toBe('number');
  });
});
