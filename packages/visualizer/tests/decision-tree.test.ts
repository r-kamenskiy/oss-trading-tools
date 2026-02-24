import { describe, it, expect, beforeEach } from 'vitest';
import { generateDecisionTree, resetNodeCounter } from '../src/decision-tree.js';

beforeEach(() => {
  resetNodeCounter();
});

/** Document with a simple expression condition */
const simpleExprDoc = {
  info: { name: 'Simple', version: '1.0.0' },
  rules: [
    {
      id: 'buy',
      trigger: 't1',
      condition: { expression: 'rsi_14 < 30' },
      action: { type: 'market_buy' },
    },
  ],
};

/** Document with all_of condition */
const allOfDoc = {
  info: { name: 'All Of', version: '1.0.0' },
  rules: [
    {
      id: 'entry',
      trigger: 't1',
      condition: {
        all_of: [
          { expression: 'rsi_14 < 30' },
          { expression: 'close > sma_200' },
          { expression: 'volume > 1000000' },
        ],
      },
      action: { type: 'market_buy' },
    },
  ],
};

/** Document with nested any_of within all_of */
const nestedDoc = {
  info: { name: 'Nested', version: '1.0.0' },
  rules: [
    {
      id: 'complex',
      trigger: 't1',
      condition: {
        all_of: [
          { expression: 'rsi_14 < 30' },
          {
            any_of: [
              { expression: 'volume > 1000000' },
              { expression: 'adx_14 > 25' },
            ],
          },
        ],
      },
      action: { type: 'market_buy' },
    },
  ],
};

/** Document with multiple rules */
const multiRuleDoc = {
  info: { name: 'Multi Rule', version: '1.0.0' },
  rules: [
    {
      id: 'buy',
      trigger: 't1',
      condition: { expression: 'rsi_14 < 30' },
      action: { type: 'market_buy' },
    },
    {
      id: 'sell',
      trigger: 't1',
      condition: { expression: 'rsi_14 > 70' },
      action: { type: 'close_position' },
    },
  ],
};

describe('generateDecisionTree', () => {
  it('generates tree for simple expression condition', () => {
    const result = generateDecisionTree(simpleExprDoc, 'buy');
    expect(result.format).toBe('mermaid');
    expect(result.title).toContain('Simple');
    expect(result.title).toContain('buy');
    expect(result.content).toContain('flowchart TB');
    expect(result.content).toContain('rsi_14 &lt; 30');
    expect(result.content).toContain('-->|true| PASS');
    expect(result.content).toContain('-->|false| FAIL');
    expect(result.content).toContain('Execute action');
    expect(result.content).toContain('Skip');
  });

  it('generates tree for all_of with multiple conditions', () => {
    const result = generateDecisionTree(allOfDoc, 'entry');
    expect(result.content).toContain('All of:');
    expect(result.content).toContain('rsi_14 &lt; 30');
    expect(result.content).toContain('close &gt; sma_200');
    expect(result.content).toContain('volume &gt; 1000000');
    expect(result.content).toContain('Check 1');
    expect(result.content).toContain('Check 2');
    expect(result.content).toContain('Check 3');
  });

  it('generates tree for nested any_of within all_of', () => {
    const result = generateDecisionTree(nestedDoc, 'complex');
    expect(result.content).toContain('All of:');
    expect(result.content).toContain('Any of:');
    expect(result.content).toContain('rsi_14 &lt; 30');
    expect(result.content).toContain('volume &gt; 1000000');
    expect(result.content).toContain('adx_14 &gt; 25');
    expect(result.content).toContain('Option A');
    expect(result.content).toContain('Option B');
  });

  it('generates tree for all rules when ruleId is omitted', () => {
    const result = generateDecisionTree(multiRuleDoc);
    expect(result.title).toContain('Decision Trees');
    // Should contain subgraphs for both rules
    expect(result.content).toContain('Rule: buy');
    expect(result.content).toContain('Rule: sell');
  });

  it('returns empty diagram for non-existent rule', () => {
    const result = generateDecisionTree(simpleExprDoc, 'nonexistent');
    expect(result.content).toContain('No matching rules');
  });

  it('generates DOT format for simple condition', () => {
    const result = generateDecisionTree(simpleExprDoc, 'buy', { format: 'dot' });
    expect(result.format).toBe('dot');
    expect(result.content).toContain('digraph DecisionTree_buy');
    expect(result.content).toContain('shape=diamond');
    expect(result.content).toContain('PASS');
    expect(result.content).toContain('FAIL');
  });

  it('handles unconditional rule', () => {
    const doc = {
      info: { name: 'Unconditional', version: '1.0.0' },
      rules: [
        { id: 'always', trigger: 't1', condition: null, action: { type: 'alert' } },
      ],
    };
    const result = generateDecisionTree(doc, 'always');
    expect(result.content).toContain('Execute action');
  });
});
