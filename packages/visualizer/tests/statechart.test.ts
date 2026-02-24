import { describe, it, expect } from 'vitest';
import { generateStatechart } from '../src/statechart.js';

/** Document with a 3-state lifecycle (accumulate -> hold -> distribute) */
const lifecycleDoc = {
  info: { name: 'BTC Lifecycle', version: '1.0.0' },
  assets: [{ id: 'btc_usdt', type: 'crypto_pair', base: 'BTC', quote: 'USDT' }],
  lifecycle: {
    initial: 'accumulate',
    states: {
      accumulate: {
        description: 'DCA buy weekly',
        on: {
          TARGET_REACHED: 'hold',
          EMERGENCY: 'stopped',
        },
      },
      hold: {
        description: 'Monitor only',
        on: {
          DOUBLE_VALUE: 'distribute',
          TRAILING_STOP_HIT: 'distribute',
          EMERGENCY: 'stopped',
        },
      },
      distribute: {
        description: 'Scale out 10%',
        on: {
          FULLY_DISTRIBUTED: 'completed',
          EMERGENCY: 'stopped',
        },
      },
      completed: {
        type: 'final',
        description: 'Strategy finished',
      },
      stopped: {
        type: 'final',
        description: 'Emergency stop',
      },
    },
  },
  triggers: {},
  rules: [],
};

/** Document without lifecycle */
const noLifecycleDoc = {
  info: { name: 'Simple Strategy', version: '1.0.0' },
  assets: [{ id: 'btc_usdt', type: 'crypto_pair' }],
  triggers: {},
  rules: [],
};

describe('generateStatechart', () => {
  it('generates correct Mermaid for 3-state lifecycle', () => {
    const result = generateStatechart(lifecycleDoc);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('mermaid');
    expect(result!.title).toBe('Statechart: BTC Lifecycle');
    expect(result!.content).toContain('stateDiagram-v2');
    expect(result!.content).toContain('[*] --> accumulate');
    expect(result!.content).toContain('accumulate --> hold : TARGET_REACHED');
    expect(result!.content).toContain('hold --> distribute : DOUBLE_VALUE');
    expect(result!.content).toContain('hold --> distribute : TRAILING_STOP_HIT');
    expect(result!.content).toContain('distribute --> completed : FULLY_DISTRIBUTED');
    // Final states
    expect(result!.content).toContain('completed --> [*]');
    expect(result!.content).toContain('stopped --> [*]');
  });

  it('returns null for document without lifecycle', () => {
    const result = generateStatechart(noLifecycleDoc);
    expect(result).toBeNull();
  });

  it('returns null for document with null lifecycle', () => {
    const result = generateStatechart({ ...noLifecycleDoc, lifecycle: null });
    expect(result).toBeNull();
  });

  it('includes state descriptions when showConditions is true', () => {
    const result = generateStatechart(lifecycleDoc, { showConditions: true });
    expect(result).not.toBeNull();
    expect(result!.content).toContain('accumulate : DCA buy weekly');
    expect(result!.content).toContain('hold : Monitor only');
  });

  it('generates DOT format output', () => {
    const result = generateStatechart(lifecycleDoc, { format: 'dot' });
    expect(result).not.toBeNull();
    expect(result!.format).toBe('dot');
    expect(result!.content).toContain('digraph Statechart');
    expect(result!.content).toContain('__start__');
    expect(result!.content).toContain('__start__ -> accumulate');
    expect(result!.content).toContain('accumulate -> hold');
  });

  it('handles transitions with guard conditions (array format)', () => {
    const doc = {
      info: { name: 'Guarded', version: '1.0.0' },
      lifecycle: {
        initial: 'a',
        states: {
          a: {
            transitions: [
              { trigger: 'GO', target: 'b', guard: 'value > 100' },
            ],
          },
          b: { type: 'final' },
        },
      },
    };
    const result = generateStatechart(doc);
    expect(result).not.toBeNull();
    expect(result!.content).toContain('[value &gt; 100]');
  });

  it('respects LR direction', () => {
    const result = generateStatechart(lifecycleDoc, { direction: 'LR' });
    expect(result).not.toBeNull();
    expect(result!.content).toContain('direction LR');
  });
});
