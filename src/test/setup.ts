import '@testing-library/jest-dom/vitest';
import { transferableAbortController } from 'node:util';

const NodeAbortController = transferableAbortController().constructor;

globalThis.AbortController = NodeAbortController;
