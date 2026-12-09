import { createBrowserRouter } from 'react-router'
import { RequireSection, RequireAppUser } from '../auth/guards'
import { RouteError } from '../components/states/RouteError'
import { AppShell } from '../shell/AppShell'
import { LandingRoute, NotFoundRoute, SignInRoute } from './routeElements'
import { SECTIONS } from './sections'

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      { path: '/sign-in', element: <SignInRoute /> },
      {
        element: <RequireAppUser />,
        children: [
          {
            element: <AppShell />,
            children: [
              { index: true, element: <LandingRoute /> },
              ...SECTIONS.map((section) => ({
                path: `${section.path}/*`,
                element: (
                  <RequireSection section={section}>
                    <section.Page />
                  </RequireSection>
                ),
              })),
              { path: '*', element: <NotFoundRoute /> },
            ],
          },
        ],
      },
    ],
  },
])
