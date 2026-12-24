import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Card, EmptyState } from './components/ui'
import { BillDetail } from './pages/BillDetail'
import { Bills } from './pages/Bills'
import { Dashboard } from './pages/Dashboard'
import { Household } from './pages/Household'
import { Documents } from './pages/Documents'
import { SettleUp } from './pages/SettleUp'
import { Calendar } from './pages/Calendar'
import { Activity } from './pages/Activity'
import { Reminders } from './pages/Reminders'
import { Savings } from './pages/Savings'
import { Income } from './pages/Income'
import { Settings } from './pages/Settings'
import { SubscriptionDetail, Subscriptions } from './pages/Subscriptions'
import { Vehicles } from './pages/Vehicles'
import { UpiPayments } from './pages/Upi'
import { AppStoreProvider } from './store/AppStore'
import { ProfileGate, useProfileSession } from './store/ProfileGate'
import { AuthProvider, RequireAuth, useAuth } from './store/Auth'
import { Login } from './pages/Login'
import { ForgotPassword } from './pages/auth/ForgotPassword'
import { Signup } from './pages/auth/Signup'
import { DeleteAccountInfo } from './pages/auth/DeleteAccountInfo'
import type { ReactNode } from 'react'
import { Compass } from 'lucide-react'
import { FirstOpenPrompt } from './components/ReminderPrompt'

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

/** Gives each opened profile its own store; switching login or profile re-mounts it.
 *  Only the signed-in routes sit inside it, so signing in mid-way through the
 *  sign-up or reset flow doesn't re-mount (and reset) those forms. */
function ProfileStore({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const { profileId } = useProfileSession()
  return <AppStoreProvider key={`${session?.accountId ?? 'signed-out'}:${profileId}`}>{children}</AppStoreProvider>
}

/** The gate is per login too: a different sign-in starts at its own profile picker. */
function AccountGate({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  return <ProfileGate key={session?.accountId ?? 'signed-out'}>{children}</ProfileGate>
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <FirstOpenPrompt />
        <Routes>
          <Route path="login" element={<Login />} />
          <Route path="signup" element={<Signup />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="delete-account" element={<DeleteAccountInfo />} />
          <Route
            element={
              <RequireAuth>
                <AccountGate>
                  <ProfileStore>
                    <Outlet />
                  </ProfileStore>
                </AccountGate>
              </RequireAuth>
            }
          >
            {/* Setup now happens on the profile screens (first profile = admin). */}
            <Route path="configure" element={<Navigate to="/" replace />} />
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="bills" element={<Bills />} />
              <Route path="bills/:id" element={<BillDetail />} />
              <Route path="subscriptions" element={<Subscriptions />} />
              <Route path="subscriptions/:id" element={<SubscriptionDetail />} />
              <Route path="household" element={<Household />} />
              <Route path="settle-up" element={<SettleUp />} />
              <Route path="upi" element={<UpiPayments />} />
              <Route path="vehicles" element={<Vehicles />} />
              <Route path="savings" element={<Savings />} />
              <Route path="income" element={<Income />} />
              <Route path="documents" element={<Documents />} />
              <Route path="calendar" element={<Calendar />} />
              <Route path="activity" element={<Activity />} />
              <Route path="reminders" element={<Reminders />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
