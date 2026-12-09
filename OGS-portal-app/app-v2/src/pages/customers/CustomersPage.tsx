import { Route, Routes } from 'react-router'
import CustomerDetail from './CustomerDetail'
import CustomerList from './CustomerList'

export default function CustomersPage() {
  return (
    <Routes>
      <Route index element={<CustomerList />} />
      <Route path=":customerId/*" element={<CustomerDetail />} />
    </Routes>
  )
}
