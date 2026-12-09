import { Suspense, useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { prefetchSections, sectionsFor, SECTIONS } from '../app/sections'
import { useSignedInUser } from '../auth/authContext'
import { LoadingState, OfflineBanner } from '../components/states/states'
import './shell.css'

/**
 * Mobile: top bar + bottom tab bar. Tablet/desktop (>= 768px): left sidebar.
 * One <nav> element; CSS moves it, so screen readers see a single landmark.
 */
export function AppShell() {
  const { role } = useSignedInUser()
  const sections = sectionsFor(role)
  const location = useLocation()
  const current = SECTIONS.find((s) => location.pathname.startsWith(s.path))

  useEffect(() => {
    prefetchSections(role)
  }, [role])

  useEffect(() => {
    document.title = current ? `${current.label} · Ohio Gas Supply` : 'Ohio Gas Supply'
  }, [current])

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="shell__topbar">
        <img className="shell__logo" src="/brand/ogs-logo-on-dark.svg" alt="Ohio Gas Supply" width="96" height="38" />
        <span className="shell__title">{current?.label ?? ''}</span>
      </header>

      <nav className="shell__nav" aria-label="Main">
        <div className="shell__brand">
          <img src="/brand/ogs-logo-on-dark.svg" alt="Ohio Gas Supply" width="132" height="52" />
        </div>
        <ul className="shell__tabs">
          {sections.map(({ id, path, label, icon: Icon }) => (
            <li key={id} className={id === 'settings' ? 'shell__tab shell__tab--end' : 'shell__tab'}>
              <NavLink to={path} className="shell__link">
                <Icon className="shell__icon" />
                <span className="shell__label">{label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <main id="main" className="shell__main" tabIndex={-1}>
        <OfflineBanner />
        <Suspense fallback={<LoadingState />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}
