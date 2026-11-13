import type { ReactNode } from 'react'
import { Navigate, type RouteObject } from 'react-router'
import { ComingSoon } from '../components/ComingSoon.tsx'
import { AdminLayout } from '../layouts/AdminLayout.tsx'
import { PosLayout } from '../layouts/PosLayout.tsx'
import { NotFoundPage } from '../pages/NotFoundPage.tsx'
import { RouteErrorPage } from '../pages/RouteErrorPage.tsx'
import { GiaoDienPage } from '../pages/thiet-lap/GiaoDienPage.tsx'
import { NAV_LEAVES, POS_NAV } from './navigation.ts'

/** Màn hình đã có giao diện thật. Màn hình còn lại hiển thị ComingSoon kèm phase. */
const IMPLEMENTED: Record<string, ReactNode> = {
  '/thiet-lap/giao-dien': <GiaoDienPage />,
}

const relative = (path: string, base: string) => path.slice(base.length).replace(/^\//, '')

export const appRoutes: RouteObject[] = [
  {
    path: '/ban-hang',
    element: <PosLayout />,
    errorElement: <RouteErrorPage />,
    children: POS_NAV.map((leaf) =>
      leaf.path === '/ban-hang'
        ? { index: true, element: <ComingSoon label={leaf.label} phase={leaf.phase} /> }
        : {
            path: relative(leaf.path, '/ban-hang'),
            element: <ComingSoon label={leaf.label} phase={leaf.phase} />,
          },
    ),
  },
  {
    path: '/',
    element: <AdminLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <Navigate to="/tong-quan" replace /> },
      ...NAV_LEAVES.map((leaf) => ({
        path: relative(leaf.path, ''),
        element: IMPLEMENTED[leaf.path] ?? <ComingSoon label={leaf.label} phase={leaf.phase} />,
      })),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
