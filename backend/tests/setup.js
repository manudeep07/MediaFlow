import { vi } from 'vitest';

const mockLookup = vi.fn(async (_host, options) => {
  if (options && options.all) {
    return [{ address: '93.184.216.34', family: 4 }];
  }
  return { address: '93.184.216.34', family: 4 };
});

vi.mock('node:dns/promises', () => ({
  default: {
    lookup: mockLookup,
  },
  lookup: mockLookup,
}));
