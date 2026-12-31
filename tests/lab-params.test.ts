import { describe, expect, it } from 'vitest';
import { MOODS, MOTION, POSES, readParams } from '../src/lab/params';

describe('buddy lab query', () => {
  it('takes ids', () => {
    expect(readParams('?mood=error&pose=boat&paper=sky&motion=still')).toEqual({ mood: 'error', pose: 'boat', paper: 'sky', motion: 'still', fold: null, edit: false });
    expect(readParams('?mood=curious&pose=dogear').mood).toBe('curious');
  });

  it('takes the names the lab shows, in any case', () => {
    expect(readParams('?edit=1').edit).toBe(true);
    expect(readParams('?edit=0').edit).toBe(false);
    expect(readParams('?mood=ideas').mood).toBe('curious');
    expect(readParams('?mood=Mistake').mood).toBe('surprised');
    expect(readParams('?mood=paused').mood).toBe('asleep');
    expect(readParams('?pose=dog-ear').pose).toBe('dogear');
    expect(readParams('?pose=paper%20plane').pose).toBe('plane');
    expect(readParams('?pose=tucked').pose).toBe('tucked');
    expect(readParams('?pose=follow-mood').pose).toBe('auto');
    expect(readParams('?motion=Still').motion).toBe('still');
    expect(readParams('?paper=Sky').paper).toBe('sky');
  });

  it('matches every option by its id and by its name', () => {
    for (const m of MOODS) {
      expect(readParams(`?mood=${encodeURIComponent(m.value)}`).mood).toBe(m.value);
      expect(readParams(`?mood=${encodeURIComponent(m.label)}`).mood).toBe(m.value);
    }
    for (const p of POSES) expect(readParams(`?pose=${encodeURIComponent(p.label)}`).pose).toBe(p.value);
    for (const v of MOTION) expect(readParams(`?motion=${encodeURIComponent(v.label)}`).motion).toBe(v.value);
  });

  it('falls back on anything else', () => {
    expect(readParams('?mood=grumpy&pose=zeppelin&paper=constructor&motion=fast')).toEqual({ mood: 'clear', pose: 'auto', paper: 'lemon', motion: 'lively', fold: null, edit: false });
    expect(readParams('')).toEqual({ mood: 'clear', pose: 'auto', paper: 'lemon', motion: 'lively', fold: null, edit: false });
  });

  it('reads how far through its folds to start', () => {
    expect(readParams('?pose=crane&fold=0.5').fold).toBe(0.5);
    expect(readParams('?fold=3').fold).toBe(1);
    expect(readParams('?fold=soon').fold).toBeNull();
  });
});
