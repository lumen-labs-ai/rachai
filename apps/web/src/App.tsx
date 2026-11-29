import { Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { BalancesSection } from './pages/BalancesSection'
import { ExpensesSection } from './pages/ExpensesSection'
import { GroupPage } from './pages/GroupPage'
import { GroupsPage } from './pages/GroupsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ParticipantsSection } from './pages/ParticipantsSection'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<GroupsPage />} />
        <Route path="grupos/:groupId" element={<GroupPage />}>
          <Route index element={<ParticipantsSection />} />
          <Route path="despesas" element={<ExpensesSection />} />
          <Route path="saldos" element={<BalancesSection />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
