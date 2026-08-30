import { Navigate, type RouteObject } from 'react-router-dom';

import { NotFoundPage } from './NotFoundPage';
import { LoginCallbackPage } from './session/LoginCallbackPage';
import { LoginPage } from './session/LoginPage';

const cbtHydrateFallback = (
  <main className="cbt-page" aria-labelledby="cbt-hydrate-title">
    <h1 id="cbt-hydrate-title">Mirror-View CBT</h1>
    <p role="status">페이지를 불러오는 중입니다.</p>
  </main>
);

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <Navigate to="/cbt" replace />,
  },
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/login/callback',
    element: <LoginCallbackPage />,
  },
  {
    path: '/cbt/print/:printableSetId',
    hydrateFallbackElement: cbtHydrateFallback,
    lazy: async () => {
      const { PrintableSetPage, PrintableSetRouteError } = await import(
        '../features/cbt/printable-set/PrintableSetPage'
      );

      return {
        Component: PrintableSetPage,
        ErrorBoundary: PrintableSetRouteError,
      };
    },
  },
  {
    path: '/cbt',
    hydrateFallbackElement: cbtHydrateFallback,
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
      {
        path: 'exams/:examSlug',
        lazy: async () => {
          const { ExamDetailPage } = await import(
            '../features/cbt/catalog/ExamDetailPage'
          );

          return { Component: ExamDetailPage };
        },
      },
      {
        path: 'papers/:paperId',
        lazy: async () => {
          const { PaperDetailPage } = await import('../features/cbt/paper/PaperDetailPage');

          return { Component: PaperDetailPage };
        },
      },
      {
        path: 'attempts/:attemptId',
        lazy: async () => {
          const { AttemptPage } = await import('../features/cbt/attempt/AttemptPage');

          return { Component: AttemptPage };
        },
      },
      {
        path: 'attempts/:attemptId/result',
        lazy: async () => {
          const { ResultPage } = await import('../features/cbt/result/ResultPage');

          return { Component: ResultPage };
        },
      },
      {
        path: 'print-builder',
        lazy: async () => {
          const { PrintBuilderPage } = await import('../features/cbt/printable-set/PrintBuilderPage');
          return { Component: PrintBuilderPage };
        },
      },
      {
        path: 'history',
        lazy: async () => {
          const [{ HistoryPage }, { RequireUser }] = await Promise.all([
            import('../features/cbt/history/HistoryPage'),
            import('./session/RequireUser'),
          ]);
          return { Component: () => <RequireUser><HistoryPage /></RequireUser> };
        },
      },
      {
        path: 'wrong-answers',
        lazy: async () => {
          const [{ WrongAnswersPage }, { RequireUser }] = await Promise.all([
            import('../features/cbt/wrong-answers/WrongAnswersPage'),
            import('./session/RequireUser'),
          ]);
          return { Component: () => <RequireUser><WrongAnswersPage /></RequireUser> };
        },
      },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
];
