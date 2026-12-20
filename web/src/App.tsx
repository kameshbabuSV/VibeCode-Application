import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Card, EmptyState } from './components/ui'
import { BillDetail } from './pages/BillDetail'
import { Bills } from './pages/Bills'
import { Dashboard } from './pages/Dashboard'
import { Household } from './pages/Household'
import { Reminders } from './pages/Reminders'
import { Savings } from './pages/Savings'
import { Settings } from './pages/Settings'
import { SubscriptionDetail, Subscriptions } from './pages/Subscriptions'
import { Vehicles } from './pages/Vehicles'
import { AppStoreProvider, RequireSetup } from './store/AppStore'
import { AuthProvider, RequireAuth, useAuth } from './store/Auth'
import { Configure } from './pages/Configure'
import { Login } from './pages/Login'
import type { ReactNode } from 'react'
import { Compass } from 'lucide-react'

function NotFound() {
  return (
    <Card>
      <EmptyState icon={Compass} title="Page not found">
        <Link to="/" className="font-medium text-brand-600">
          Back to dashboard
        </Link>
      </EmptyState>
    </Card>
  )
}

/** Gives each signed-in account its own store; switching accounts re-mounts it. */
function AccountStore({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  return <AppStoreProvider key={session?.accountId ?? 'signed-out'}>{children}</AppStoreProvider>
}

export default function App() {
  return (
    <AuthProvider>
      <AccountStore>
        <BrowserRouter>
          <Routes>
            <Route path="login" element={<Login />} />
            <Route
              path="configure"
              element={
                <RequireAuth>
                  <Configure />
                </RequireAuth>
              }
            />
            <Route
              element={
                <RequireAuth>
                  <RequireSetup>
                    <Layout />
                  </RequireSetup>
                </RequireAuth>
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="bills" element={<Bills />} />
              <Route path="bills/:id" element={<BillDetail />} />
              <Route path="subscriptions" element={<Subscriptions />} />
              <Route path="subscriptions/:id" element={<SubscriptionDetail />} />
              <Route path="household" element={<Household />} />
              <Route path="vehicles" element={<Vehicles />} />
              <Route path="savings" element={<Savings />} />
              <Route path="reminders" element={<Reminders />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AccountStore>
    </AuthProvider>
  )
}
