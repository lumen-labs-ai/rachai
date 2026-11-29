import { Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { OnlyWithoutSession, RequireSession } from './components/SessionRoutes'
import { BalancesSection } from './pages/BalancesSection'
import { ExpensesSection } from './pages/ExpensesSection'
import { GroupPage } from './pages/GroupPage'
import { GroupsPage } from './pages/GroupsPage'
import { LoginPage } from './pages/LoginPage'
import { MembersSection } from './pages/MembersSection'
import { NotFoundPage } from './pages/NotFoundPage'
import { ParticipantsSection } from './pages/ParticipantsSection'
import { RegisterPage } from './pages/RegisterPage'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<OnlyWithoutSession />}>
          <Route path="entrar" element={<LoginPage />} />
          <Route path="cadastrar" element={<RegisterPage />} />
        </Route>
        <Route element={<RequireSession />}>
          <Route index element={<GroupsPage />} />
          <Route path="grupos/:groupId" element={<GroupPage />}>
            <Route index element={<ParticipantsSection />} />
            <Route path="despesas" element={<ExpensesSection />} />
            <Route path="saldos" element={<BalancesSection />} />
            <Route path="membros" element={<MembersSection />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
