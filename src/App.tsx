import { createBrowserRouter, RouterProvider } from 'react-router-dom';

import { appRoutes } from './app/router';
import { AuthSessionProvider } from './app/session/AuthSession';

const router = createBrowserRouter(appRoutes);

export default function App() {
  return (
    <AuthSessionProvider>
      <RouterProvider router={router} />
    </AuthSessionProvider>
  );
}
