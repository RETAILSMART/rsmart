import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client.ts'
import { queryKeys } from '../api/hooks.ts'
import { ENV } from '../config/env.ts'
import { hydrateOfflineCache, installOfflineCache } from './offlineCache.ts'

/** Lỗi phía client (4xx) không thử lại: thử lại không đổi được kết quả, chỉ làm chậm thông báo lỗi. */
const shouldRetry = (failureCount: number, error: unknown) =>
  failureCount < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500)

/** Hết phiên (401) hoặc đang dùng mật khẩu tạm (403 CAN_DOI_MAT_KHAU) giữa chừng → kiểm lại tài khoản; AuthGate chuyển trang. */
const needsAuthCheck = (error: unknown) =>
  !ENV.useMock &&
  error instanceof ApiError &&
  (error.status === 401 || (error.status === 403 && error.code === 'CAN_DOI_MAT_KHAU'))

export function createQueryClient(options: { retry?: boolean; persistOffline?: boolean } = {}): QueryClient {
  const recheck = (error: unknown, isAccountQuery = false) => {
    if (needsAuthCheck(error) && !isAccountQuery)
      void client.invalidateQueries({ queryKey: queryKeys.taiKhoan })
  }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => recheck(error, query.queryKey.join('/') === queryKeys.taiKhoan.join('/')),
    }),
    mutationCache: new MutationCache({ onError: (error) => recheck(error) }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: options.retry === false ? false : shouldRetry,
        refetchOnWindowFocus: false,
      },
    },
  })
  // Chạy với backend thật: giữ bản sao dữ liệu POS trên máy để tải lại trang khi mất mạng vẫn bán được
  if (!ENV.useMock && options.persistOffline !== false) {
    hydrateOfflineCache(client)
    installOfflineCache(client)
  }
  return client
}
