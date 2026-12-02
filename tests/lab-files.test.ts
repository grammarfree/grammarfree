import { describe, expect, it } from 'vitest';
import { fileName } from '../src/lab/shell/files';

describe('lab export file names', () => {
  it('makes a safe name', () => {
    expect(fileName('crane', 'fold.txt')).toBe('crane.fold.txt');
    expect(fileName('Dog ear!', 'ts')).toBe('dog-ear.ts');
    expect(fileName('!!!', 'ts')).toBe('model.ts');
  });
});
