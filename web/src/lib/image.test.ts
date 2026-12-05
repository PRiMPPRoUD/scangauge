import { describe, expect, it } from 'vitest';
import { scaledSize } from './image';

describe('scaledSize', () => {
  it('caps the long edge and keeps the aspect ratio', () => {
    expect(scaledSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it('leaves small images untouched', () => {
    expect(scaledSize(1000, 800, 1600)).toEqual({ width: 1000, height: 800 });
  });
});
