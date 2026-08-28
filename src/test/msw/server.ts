import { setupServer } from 'msw/node';

import { cbtHandlers } from './handlers';

export const server = setupServer(...cbtHandlers);
