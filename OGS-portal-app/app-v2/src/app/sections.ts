/**
 * The app's top-level sections, their routes, and which roles may open them.
 * This is the ONLY place section access is defined: navigation and route
 * guards both read it. Firestore rules are the real enforcement for data.
 */
import type { ComponentType, LazyExoticComponent } from 'react'
import { lazy } from 'react'
import type { AppRole } from '../auth/roles'
import {
  AssetsIcon,
  BillingIcon,
  CustomersIcon,
  DispatchIcon,
  OrdersIcon,
  SettingsIcon,
} from '../shell/icons'

export type SectionId = 'orders' | 'dispatch' | 'customers' | 'assets' | 'billing' | 'settings'

type Loader = () => Promise<{ default: ComponentType }>

export type Section = {
  id: SectionId
  path: `/${string}`
  label: string
  icon: ComponentType<{ className?: string }>
  roles: readonly AppRole[]
  load: Loader
  Page: LazyExoticComponent<ComponentType>
}

function section(def: Omit<Section, 'Page'>): Section {
  return { ...def, Page: lazy(def.load) }
}

const ALL: readonly AppRole[] = ['admin', 'staff', 'driver']
const OFFICE: readonly AppRole[] = ['admin', 'staff']

export const SECTIONS: readonly Section[] = [
  section({ id: 'orders', path: '/orders', label: 'Orders', icon: OrdersIcon, roles: ALL, load: () => import('../pages/orders/OrdersPage') }),
  section({ id: 'dispatch', path: '/dispatch', label: 'Dispatch', icon: DispatchIcon, roles: ALL, load: () => import('../pages/dispatch/DispatchPage') }),
  section({ id: 'customers', path: '/customers', label: 'Customers', icon: CustomersIcon, roles: OFFICE, load: () => import('../pages/customers/CustomersPage') }),
  section({ id: 'assets', path: '/assets', label: 'Assets', icon: AssetsIcon, roles: ALL, load: () => import('../pages/assets/AssetsPage') }),
  section({ id: 'billing', path: '/billing', label: 'Billing', icon: BillingIcon, roles: OFFICE, load: () => import('../pages/billing/BillingPage') }),
  section({ id: 'settings', path: '/settings', label: 'Settings', icon: SettingsIcon, roles: ALL, load: () => import('../pages/settings/SettingsPage') }),
]

export const DEFAULT_SECTION: SectionId = 'orders'

export function canAccess(section: Section, role: AppRole | null): boolean {
  return role !== null && section.roles.includes(role)
}

export function sectionsFor(role: AppRole | null): Section[] {
  return SECTIONS.filter((s) => canAccess(s, role))
}

/** Where "/" sends a user: Orders if allowed, otherwise their first section. */
export function landingPathFor(role: AppRole | null): string {
  const allowed = sectionsFor(role)
  return (allowed.find((s) => s.id === DEFAULT_SECTION) ?? allowed[0])?.path ?? '/settings'
}

/** Warm the remaining section chunks once the first screen is idle. */
export function prefetchSections(role: AppRole | null): void {
  const run = () => {
    for (const s of sectionsFor(role)) void s.load().catch(() => undefined)
  }
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 })
  else setTimeout(run, 2000)
}
