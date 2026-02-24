/**
 * Deterministic pseudo-random number generator using xorshift128.
 *
 * Given the same seed, the sequence of generated numbers is always identical,
 * making fuzz campaigns reproducible.
 */
export class SeededRng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: number) {
    // Initialize state from seed using splitmix32
    this.s0 = this.splitmix32(seed);
    this.s1 = this.splitmix32(this.s0);
    this.s2 = this.splitmix32(this.s1);
    this.s3 = this.splitmix32(this.s2);
  }

  private splitmix32(state: number): number {
    state |= 0;
    state = (state + 0x9e3779b9) | 0;
    let t = state ^ (state >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    t = t ^ (t >>> 15);
    return t >>> 0;
  }

  /**
   * Generate the next random number in [0, 1).
   */
  next(): number {
    const t = this.s1 << 9;

    let r = this.s0 * 5;
    r = ((r << 7) | (r >>> 25)) * 9;

    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = (this.s3 << 11) | (this.s3 >>> 21);

    return (r >>> 0) / 4294967296;
  }

  /**
   * Generate a random integer in [min, max] (inclusive).
   */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /**
   * Generate a random float in [min, max).
   */
  nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }

  /**
   * Generate a random boolean with the given probability of being true.
   * @param probability Probability of returning true (default 0.5).
   */
  nextBool(probability = 0.5): boolean {
    return this.next() < probability;
  }

  /**
   * Pick a random element from an array.
   */
  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) {
      throw new Error('Cannot pick from empty array');
    }
    return arr[this.nextInt(0, arr.length - 1)] as T;
  }

  /**
   * Pick multiple unique random elements from an array.
   */
  pickMultiple<T>(arr: readonly T[], count: number): T[] {
    if (count > arr.length) {
      throw new Error('Cannot pick more elements than array length');
    }
    const copy = [...arr];
    const result: T[] = [];
    for (let i = 0; i < count; i++) {
      const idx = this.nextInt(0, copy.length - 1);
      result.push(copy[idx] as T);
      copy.splice(idx, 1);
    }
    return result;
  }

  /**
   * Shuffle an array in place using Fisher-Yates algorithm.
   * Returns the same array reference.
   */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      const tmp = arr[i];
      arr[i] = arr[j] as T;
      arr[j] = tmp as T;
    }
    return arr;
  }
}
