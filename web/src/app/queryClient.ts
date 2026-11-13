import { QueryClient } from '@tanstack/react-query'

export function createQueryClient(options: { retry?: boolean } = {}): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: options.retry === false ? false : 1, refetchOnWindowFocus: false },
    },
  })
}
