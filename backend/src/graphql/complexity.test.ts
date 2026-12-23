jest.mock('../config', () => ({
  config: { graphql: { maxDepth: 5, maxComplexity: 100 } },
}));

import { parse, validate, buildSchema } from 'graphql';
import depthLimit from 'graphql-depth-limit';
import { complexityLimitRule } from './complexity';

const schema = buildSchema(`
  type Query {
    groups: [Group]
    members: [Member]
    transactions: [Transaction]
    recommendations: [Recommendation]
    search(term: String): [SearchResult]
    health: String
  }
  type Group { id: ID members: [Member] transactions: [Transaction] }
  type Member { id: ID groups: [Group] }
  type Transaction { id: ID }
  type Recommendation { id: ID group: Group }
  type SearchResult { id: ID }
`);

const rules = (max = 100, maxDepth = 5) => [depthLimit(maxDepth), complexityLimitRule(max)];
const run = (query: string, max = 100, maxDepth = 5) =>
  validate(schema, parse(query), rules(max, maxDepth));

describe('graphql complexity/depth rules', () => {
  it('accepts a cheap query', () => {
    expect(run('{ health }')).toHaveLength(0);
  });

  it('rejects query over complexity budget', () => {
    const errors = run('{ search(term: "x") { id } recommendations { id group { id } } groups { id members { id } transactions { id } } }', 10);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].message).toMatch(/exceeds maximum allowed complexity/);
  });

  it('rejects too-deep query', () => {
    const deep = '{ groups { members { groups { members { groups { members { id } } } } } } }';
    const errors = run(deep, 1000, 4);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('counts nested list fields (field cost map)', () => {
    const q = '{ groups { members { id } } }';
    expect(run(q, 100)).toHaveLength(0);
    const errors = run(q, 10);
    expect(errors.length).toBeGreaterThan(0);
  });
});
