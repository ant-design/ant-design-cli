import { vi } from 'vitest';

// Conf creates the user's config and cache directories during import, before spies run.
vi.mock('conf', () => ({
  default: class extends Map<string, unknown> {
    constructor() {
      super();
    }
  },
}));
