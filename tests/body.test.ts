import { describe, expect, it } from 'vitest';
import { capacities, damagePart, efficiency, freshBody, immunity, vitalDestroyed } from '../src/sim/body';

describe('body rules (M5a)', () => {
  it('a healthy body has full capacities and immunity', () => {
    const b = freshBody();
    const c = capacities(b);
    expect(c.moving).toBeCloseTo(1);
    expect(c.breathing).toBeCloseTo(1);
    expect(c.consciousness).toBeCloseTo(1);
    expect(immunity(b)).toBeCloseTo(1);
    expect(vitalDestroyed(b)).toBe(false);
  });

  it('losing the spine stops all movement, even with both legs', () => {
    const b = freshBody();
    b.spine.missing = true;
    expect(capacities(b).moving).toBe(0);
  });

  it('losing one leg halves movement, losing both stops it', () => {
    const b = freshBody();
    b.leg_l.missing = true;
    expect(capacities(b).moving).toBeCloseTo(0.5);
    b.leg_r.missing = true;
    expect(capacities(b).moving).toBe(0);
  });

  it('breathing depends only on the lungs: one lung halves it', () => {
    const b = freshBody();
    b.lung_l.missing = true;
    expect(capacities(b).breathing).toBeCloseTo(0.5);
    b.lung_r.missing = true;
    expect(capacities(b).breathing).toBe(0);
  });

  it('a part under a lost parent counts as lost', () => {
    const b = freshBody();
    b.shoulder_l.missing = true;
    expect(efficiency(b, 'hand_l')).toBe(0);
    expect(efficiency(b, 'hand_r')).toBe(1);
  });

  it('immunity: one kidney halves it, both kidneys leave 5 %, liver lost leaves 5 %', () => {
    const one = freshBody();
    one.kidney_l.missing = true;
    expect(immunity(one)).toBeCloseTo(0.5);

    const both = freshBody();
    both.kidney_l.missing = true;
    both.kidney_r.missing = true;
    expect(immunity(both)).toBeCloseTo(0.05);

    const liver = freshBody();
    liver.liver.missing = true;
    expect(immunity(liver)).toBeCloseTo(0.05);
  });

  it('immunity: liver and both kidneys lost removes immunity entirely', () => {
    const b = freshBody();
    b.liver.missing = true;
    b.kidney_l.missing = true;
    b.kidney_r.missing = true;
    expect(immunity(b)).toBe(0);
  });

  it('losing a vital part is death, losing a finger is not', () => {
    const finger = freshBody();
    finger.thumb_l.missing = true;
    expect(vitalDestroyed(finger)).toBe(false);

    const brain = freshBody();
    brain.brain.missing = true;
    expect(vitalDestroyed(brain)).toBe(true);
  });

  it('damage lowers a part without removing it', () => {
    const b = freshBody();
    damagePart(b, 'eye_l', 0.5);
    expect(efficiency(b, 'eye_l')).toBeCloseTo(0.5);
    expect(capacities(b).sight).toBeCloseTo(0.75);
  });
});
