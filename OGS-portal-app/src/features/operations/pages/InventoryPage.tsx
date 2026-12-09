import { useEffect, useMemo, useState } from 'react'
import { documentId, getDocs, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { AlertTriangle, ArrowRight, Box, ClipboardList, Search, Truck, Warehouse } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { customersCol, tanksCol } from '../../../lib/firestore'
import { getTanksDueForInspection } from '../../../services/tankService'
import type { Customer } from '../../../types/customer'
import type { Tank, TankStatus } from '../../../types/tank'
import './InventoryPage.css'

type InventoryFilter = 'all' | 'available' | 'deployed' | 'on_truck' | 'attention'

const STATUS: Record<TankStatus, string> = {
  available: 'In warehouse', on_truck: 'On truck', deployed: 'With customer', returned: 'Returned', inspection: 'Inspection',
}

const FILTERS: Array<{ id: InventoryFilter; label: string }> = [
  { id: 'all', label: 'All assets' },
  { id: 'available', label: 'In warehouse' },
  { id: 'deployed', label: 'With customers' },
  { id: 'on_truck', label: 'On trucks' },
  { id: 'attention', label: 'Needs attention' },
]

function formatDate(value?: { toDate?: () => Date } | null): string {
  if (!value?.toDate) return 'Inspection date not set'
  return value.toDate().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function needsInspection(tank: Tank, dueIds: Set<string>): boolean {
  return tank.status === 'inspection' || dueIds.has(tank.id)
}

function matchesFilter(tank: Tank, filter: InventoryFilter, dueIds: Set<string>): boolean {
  if (filter === 'all') return true
  if (filter === 'attention') return needsInspection(tank, dueIds)
  if (filter === 'deployed') return tank.status === 'deployed'
  return tank.status === filter
}

export default function InventoryPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const opsBase = location.pathname.startsWith('/admin') ? '/admin/ops' : '/ops'
  const [tanks, setTanks] = useState<Tank[]>([])
  const [customers, setCustomers] = useState<Record<string, Customer>>({})
  const [dueIds, setDueIds] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState<InventoryFilter>('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => onSnapshot(query(tanksCol, orderBy('gasType')), (snapshot) => {
    setTanks(snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as Tank))
    setLoading(false)
  }, () => setLoading(false)), [])

  useEffect(() => {
    let active = true
    void getTanksDueForInspection(30)
      .then((items) => { if (active) setDueIds(new Set(items.map((tank) => tank.id))) })
      .catch(() => { if (active) setDueIds(new Set()) })
    return () => { active = false }
  }, [])

  const assignedIds = useMemo(() => [...new Set(tanks.map((tank) => tank.customerId).filter((id) => id && id !== 'WAREHOUSE'))], [tanks])
  useEffect(() => {
    let active = true
    if (!assignedIds.length) { setCustomers({}); return }
    const batches = Array.from({ length: Math.ceil(assignedIds.length / 30) }, (_, index) => assignedIds.slice(index * 30, index * 30 + 30))
    void Promise.all(batches.map((batch) => getDocs(query(customersCol, where(documentId(), 'in', batch)))))
      .then((snapshots) => {
        if (!active) return
        const next: Record<string, Customer> = {}
        snapshots.forEach((snapshot) => snapshot.docs.forEach((doc) => { next[doc.id] = { ...doc.data(), id: doc.id } as Customer }))
        setCustomers(next)
      })
      .catch(() => { if (active) setCustomers({}) })
    return () => { active = false }
  }, [assignedIds])

  const counts = useMemo(() => ({
    all: tanks.length,
    available: tanks.filter((tank) => tank.status === 'available').length,
    deployed: tanks.filter((tank) => tank.status === 'deployed').length,
    on_truck: tanks.filter((tank) => tank.status === 'on_truck').length,
    attention: tanks.filter((tank) => needsInspection(tank, dueIds)).length,
  }), [tanks, dueIds])

  const visibleTanks = useMemo(() => {
    const term = search.trim().toLowerCase()
    return tanks.filter((tank) => {
      if (!matchesFilter(tank, filter, dueIds)) return false
      if (!term) return true
      const customer = customers[tank.customerId]
      return [tank.serialNumber, tank.gasType, tank.sizeLabel, tank.driverName, customer?.name]
        .some((value) => value?.toLowerCase().includes(term))
    })
  }, [tanks, filter, dueIds, search, customers])

  const openTank = (tank: Tank) => navigate(`${opsBase}/tanks`, { state: { highlightId: tank.id } })

  return (
    <main className="inventory-hub">
      <header className="inventory-hub__header">
        <div>
          <p className="inventory-hub__eyebrow">Equipment and stock</p>
          <h1>Inventory</h1>
          <p className="inventory-hub__intro">Find every cylinder and see where it is right now.</p>
        </div>
        <button className="inventory-hub__manage" onClick={() => navigate(`${opsBase}/tanks`)}>
          <ClipboardList size={17} /> <span>Manage assets</span><ArrowRight size={16} />
        </button>
      </header>

      <section className="inventory-hub__summary" aria-label="Inventory summary">
        <div className="inventory-hub__total">
          <span className="inventory-hub__total-icon"><Box size={20} /></span>
          <div><span>Total cylinders</span><strong>{loading ? '—' : counts.all}</strong></div>
          <span className="inventory-hub__total-note">Tracked assets</span>
        </div>
        <button className="inventory-hub__metric" onClick={() => setFilter('available')}>
          <span className="inventory-hub__metric-icon inventory-hub__metric-icon--warehouse"><Warehouse size={18} /></span>
          <span>In warehouse</span><strong>{loading ? '—' : counts.available}</strong>
        </button>
        <button className="inventory-hub__metric" onClick={() => setFilter('deployed')}>
          <span className="inventory-hub__metric-icon inventory-hub__metric-icon--customer"><Box size={18} /></span>
          <span>With customers</span><strong>{loading ? '—' : counts.deployed}</strong>
        </button>
        <button className="inventory-hub__metric" onClick={() => setFilter('on_truck')}>
          <span className="inventory-hub__metric-icon inventory-hub__metric-icon--truck"><Truck size={18} /></span>
          <span>On trucks</span><strong>{loading ? '—' : counts.on_truck}</strong>
        </button>
        <button className={`inventory-hub__metric ${counts.attention ? 'inventory-hub__metric--alert' : ''}`} onClick={() => setFilter('attention')}>
          <span className="inventory-hub__metric-icon inventory-hub__metric-icon--alert"><AlertTriangle size={18} /></span>
          <span>Needs attention</span><strong>{loading ? '—' : counts.attention}</strong>
        </button>
      </section>

      <section className="inventory-hub__assets">
        <div className="inventory-hub__list-header">
          <div><h2>Asset list</h2><span>{loading ? 'Loading assets…' : `${visibleTanks.length} ${visibleTanks.length === 1 ? 'cylinder' : 'cylinders'}`}</span></div>
          <label className="inventory-hub__search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search serial, gas, customer" /></label>
        </div>
        <div className="inventory-hub__filters" role="tablist" aria-label="Filter assets">
          {FILTERS.map(({ id, label }) => <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? 'is-active' : ''} onClick={() => setFilter(id)}>{label}<span>{counts[id]}</span></button>)}
        </div>

        {loading ? <div className="inventory-hub__empty">Loading assets…</div> : visibleTanks.length === 0 ? (
          <div className="inventory-hub__empty"><Box size={28} /><strong>No assets found</strong><span>Try a different filter or search term.</span></div>
        ) : (
          <div className="inventory-hub__list">
            {visibleTanks.map((tank) => {
              const alert = needsInspection(tank, dueIds)
              const customer = customers[tank.customerId]
              return (
                <button type="button" className="inventory-asset" key={tank.id} onClick={() => openTank(tank)}>
                  <span className="inventory-asset__mark"><Box size={19} /></span>
                  <span className="inventory-asset__identity"><strong>{tank.serialNumber || 'Unnumbered cylinder'}</strong><span>{tank.gasType} <i>·</i> {tank.sizeLabel}</span></span>
                  <span className="inventory-asset__assignment"><small>Current location</small><strong>{customer?.name ?? (tank.status === 'on_truck' ? tank.driverName || 'On delivery truck' : tank.customerId === 'WAREHOUSE' ? 'Warehouse' : tank.customerId ? 'Assigned customer' : 'Unassigned')}</strong></span>
                  <span className={`inventory-asset__status inventory-asset__status--${alert ? 'attention' : tank.status}`}>{alert ? 'Needs attention' : STATUS[tank.status]}</span>
                  <span className="inventory-asset__inspection"><small>Next inspection</small><strong>{formatDate(tank.nextInspectionDate)}</strong></span>
                  <ArrowRight className="inventory-asset__arrow" size={18} />
                </button>
              )
            })}
          </div>
        )}
        <footer className="inventory-hub__footer">Select an asset to view its history, update its status, or assign it to a customer.</footer>
      </section>
    </main>
  )
}
