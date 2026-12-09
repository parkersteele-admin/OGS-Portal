import { Route, Routes } from 'react-router'
import { useSignedInUser } from '../../auth/authContext'
import { PermissionDenied } from '../../components/states/states'
import OrderDetail from './OrderDetail'
import { OrderEditRoute, OrderNewRoute } from './OrderFormRoutes'
import OrderQueue from './OrderQueue'
import RecordDelivery from './RecordDelivery'
import ReviewDelivery from './ReviewDelivery'

/** Orders is the landing section. Office roles get the full queue; drivers see orders assigned to them. */
export default function OrdersPage() {
  const { role } = useSignedInUser()
  const office = role === 'admin' || role === 'staff'
  const officeOnly = (el: React.ReactElement) => (office ? el : <PermissionDenied />)
  return (
    <Routes>
      <Route index element={<OrderQueue />} />
      <Route path="new" element={officeOnly(<OrderNewRoute />)} />
      <Route path=":orderId" element={<OrderDetail />} />
      <Route path=":orderId/edit" element={officeOnly(<OrderEditRoute />)} />
      {/* Drivers may record deliveries on orders assigned to them; the server checks the assignment. */}
      <Route path=":orderId/deliver" element={<RecordDelivery />} />
      <Route path=":orderId/review" element={officeOnly(<ReviewDelivery />)} />
    </Routes>
  )
}
