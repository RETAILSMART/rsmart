import { render } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { AppProviders } from '../app/providers.tsx'
import { createQueryClient } from '../app/queryClient.ts'
import { appRoutes } from '../app/routes.tsx'

/** Render toàn bộ ứng dụng (router thật, API giả lập thật) tại một đường dẫn. */
export function renderApp(path: string) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] })
  const view = render(
    <AppProviders queryClient={createQueryClient({ retry: false })}>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { router, ...view }
}

/** Các dòng dữ liệu của bảng Ant Design (bảng cuộn ngang tách header/body thành 2 <table>). */
export const tableRows = () => [...document.querySelectorAll<HTMLElement>('tr[data-row-key]')]
export const tableRow = (key: string) => document.querySelector<HTMLElement>(`tr[data-row-key="${key}"]`)
export const columnHeaders = () =>
  [...document.querySelectorAll<HTMLElement>('thead th')].map((th) => th.textContent?.trim() ?? '')
