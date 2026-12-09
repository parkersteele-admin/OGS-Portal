import { useNavigate } from 'react-router'
import { EmptyState } from '../components/states/states'
import { AlertIcon } from '../shell/icons'

export default function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <EmptyState
      icon={AlertIcon}
      title="Page not found"
      actions={[{ label: 'Go to Orders', onClick: () => void navigate('/') }]}
    >
      <p>That address doesn't match anything in this app.</p>
    </EmptyState>
  )
}
