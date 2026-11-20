import { type QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntApp, ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import dayjs from 'dayjs'
import 'dayjs/locale/vi'
import { Fragment, type ReactNode, useState } from 'react'
import { useDemoSession } from '../auth/demoSession.ts'
import { createQueryClient } from './queryClient.ts'
import { appTheme } from './theme.ts'

dayjs.locale('vi')

/**
 * Đổi vai trò demo → dựng lại toàn bộ cây giao diện (key theo vai trò): mọi query gắn lại từ đầu và chờ quyền của vai trò
 * mới, không gọi lại API bằng quyền cũ (tránh 403 thừa) và không giữ dữ liệu của vai trò trước trên màn hình.
 */
function SessionBoundary({ children }: { children: ReactNode }) {
  const { maVaiTro } = useDemoSession()
  return <Fragment key={maVaiTro}>{children}</Fragment>
}

export function AppProviders({ children, queryClient }: { children: ReactNode; queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? createQueryClient())
  return (
    <ConfigProvider theme={appTheme} locale={viVN} componentSize="middle">
      <AntApp>
        <QueryClientProvider client={client}>
          <SessionBoundary>{children}</SessionBoundary>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  )
}
