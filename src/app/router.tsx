import { Navigate, type RouteObject } from 'react-router-dom';

import { NotFoundPage } from './NotFoundPage';

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <Navigate to="/cbt" replace />,
  },
  {
    path: '/cbt',
    lazy: async () => {
      const { CbtLayout } = await import('../features/cbt/shell/CbtLayout');
      const { CbtRouteError } = await import('../features/cbt/shell/CbtRouteError');

      return { Component: CbtLayout, ErrorBoundary: CbtRouteError };
    },
    children: [
      {
        index: true,
        lazy: async () => {
          const { CatalogPage } = await import('../features/cbt/catalog/CatalogPage');

          return { Component: CatalogPage };
        },
      },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
];
