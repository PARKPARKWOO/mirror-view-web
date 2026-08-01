import '@testing-library/jest-dom/vitest';
import { transferableAbortController } from 'node:util';

// node:util returns an AbortController instance, but TypeScript types its
// inherited constructor property as Function rather than its concrete class.
const NodeAbortController = transferableAbortController().constructor as typeof AbortController;

globalThis.AbortController = NodeAbortController;
