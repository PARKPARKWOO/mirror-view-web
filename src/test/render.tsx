import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type DataRouter as Router } from 'react-router-dom';

import { appRoutes } from '../app/router';

export function renderAppAt(path: string): ReturnType<typeof render> & { router: Router } {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });

  return { router, ...render(<RouterProvider router={router} />) };
}
