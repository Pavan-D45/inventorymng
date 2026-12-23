/** Which screen for which address. The server enforces the roles; this only chooses the view. */
import { Link, Navigate, Route, Routes } from 'react-router';
import { useAuth } from './auth/auth-context';
import { LoginPage } from './auth/login-page';
import { ForcedPasswordPage, PasswordPage } from './auth/password-page';
import { Button, ErrorAlert, PageHeader } from './components/ui';
import { AllocatePage } from './features/allocations/allocate-page';
import { AllocationPage } from './features/allocations/allocation-page';
import { AllocationsPage } from './features/allocations/allocations-page';
import { CategoriesPage } from './features/catalogue/categories-page';
import { ProductsPage } from './features/catalogue/products-page';
import { DashboardPage } from './features/dashboard/dashboard-page';
import { EmployeePage } from './features/employees/employee-page';
import { EmployeesPage } from './features/employees/employees-page';
import {
  MyAllocationPage,
  MyAllocationsPage,
  MyProfilePage,
  MyReturnPage,
  MyReturnsPage,
  MyStockPage,
} from './features/me/my-pages';
import { RecordReturnPage } from './features/returns/record-return-page';
import { ReturnPage } from './features/returns/return-page';
import { ReturnsPage } from './features/returns/returns-page';
import { MySalesPage } from './features/sales/my-sales-page';
import { SalesPage } from './features/sales/sales-page';
import { CorrectPage } from './features/stock/correct-page';
import { HistoryPage } from './features/stock/history-page';
import { ReceivePage } from './features/stock/receive-page';
import { AdminLayout } from './layouts/admin-layout';
import { EmployeeLayout } from './layouts/employee-layout';

function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <Link to="/" className="font-medium text-brand underline">
        Go to the start page
      </Link>
    </>
  );
}

export function App() {
  const { state, retry } = useAuth();

  if (state.status === 'loading') {
    return (
      <p role="status" className="p-10 text-center text-muted">
        Loading…
      </p>
    );
  }
  if (state.status === 'offline') {
    return (
      <main className="mx-auto max-w-md space-y-4 px-4 py-10">
        <ErrorAlert error={state.error} />
        <Button onClick={retry}>Try again</Button>
      </main>
    );
  }
  if (state.status === 'signed-out') return <LoginPage />;
  if (state.user.mustChangePassword) return <ForcedPasswordPage />;

  if (state.user.role === 'EMPLOYEE') {
    return (
      <Routes>
        <Route element={<EmployeeLayout />}>
          <Route index element={<MyStockPage />} />
          <Route path="sales" element={<MySalesPage />} />
          <Route path="allocations" element={<MyAllocationsPage />} />
          <Route path="allocations/:id" element={<MyAllocationPage />} />
          <Route path="returns" element={<MyReturnsPage />} />
          <Route path="returns/:id" element={<MyReturnPage />} />
          <Route path="profile" element={<MyProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="allocations" element={<AllocationsPage />} />
        <Route path="allocations/new" element={<AllocatePage />} />
        <Route path="allocations/:id" element={<AllocationPage />} />
        <Route path="returns" element={<ReturnsPage />} />
        <Route path="returns/new/:employeeId" element={<RecordReturnPage />} />
        <Route path="returns/:id" element={<ReturnPage />} />
        <Route path="sales" element={<SalesPage />} />
        <Route path="products" element={<ProductsPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="stock" element={<ReceivePage />} />
        <Route path="correct" element={<CorrectPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="employees" element={<EmployeesPage />} />
        <Route path="employees/:id" element={<EmployeePage />} />
        <Route path="password" element={<PasswordPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
