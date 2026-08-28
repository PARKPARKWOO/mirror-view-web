import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { transferableAbortController } from 'node:util';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { server } from './msw/server';

// node:util returns an AbortController instance, but TypeScript types its
// inherited constructor property as Function rather than its concrete class.
const NodeAbortController = transferableAbortController().constructor as typeof AbortController;

globalThis.AbortController = NodeAbortController;

beforeAll(() => {
  server.listen({
    onUnhandledRequest(request, print) {
      if (new URL(request.url).pathname.startsWith('/api/v1/cbt/')) {
        print.error();
      }
    },
  });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
