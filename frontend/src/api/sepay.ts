/**
 * SePay — tự xác nhận tiền chuyển khoản (chỉ máy chủ thật có API này; bản kiểm thử trong bộ nhớ → coi như chưa bật).
 * POS hỏi 3 giây / lần khi đang hiện VietQR; màn Đối soát lấy giao dịch / đồng bộ ngay; Thiết lập hiện trạng thái.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiSend } from './client.ts'
import type { DongBoSePayKetQua, DongSaoKeBody, ItemResponse, TienVeSePay, TrangThaiSePay } from './types.ts'

export const SEPAY_TAT: TrangThaiSePay = {
  bat: false,
  hoiDinhKy: false,
  webhook: false,
  soTaiKhoan: null,
  lanDongBoCuoi: null,
  lanWebhookCuoi: null,
  giaoDichMoiNhat: null,
  loiCuoi: null,
  soGiaoDich: 0,
}

/** POS hỏi lại sau chừng này (ms) khi chưa thấy đủ tiền. */
export const CHU_KY_HOI_TIEN_VE_MS = 3000

/** Trạng thái (máy chủ không có API / lỗi → chưa bật). */
export async function docTrangThaiSePay(signal?: AbortSignal): Promise<TrangThaiSePay> {
  try {
    return (await apiGet<ItemResponse<TrangThaiSePay>>('/sepay/trang-thai', undefined, signal)).data
  } catch {
    return SEPAY_TAT
  }
}

export function useTrangThaiSePay(o: { enabled?: boolean; refetchMs?: number } = {}) {
  return useQuery({
    queryKey: ['sepay', 'trang-thai'],
    queryFn: ({ signal }) => docTrangThaiSePay(signal),
    enabled: o.enabled ?? true,
    staleTime: 60_000,
    refetchInterval: o.refetchMs ?? false,
  })
}

/** POS: tiền mã RSM `ma` đã về chưa — hỏi lại 3 giây / lần tới khi đủ (DU) hoặc đóng cửa sổ. */
export function useTienVeSePay(ma: string, soTien: number, enabled: boolean) {
  return useQuery({
    queryKey: ['sepay', 'tien-ve', ma, soTien],
    queryFn: ({ signal }) =>
      apiGet<ItemResponse<TienVeSePay>>('/sepay/tien-ve', { ma, soTien }, signal).then((r) => r.data),
    enabled,
    retry: false,
    gcTime: 0,
    refetchInterval: (q) => (q.state.data?.trangThai === 'DU' ? false : CHU_KY_HOI_TIEN_VE_MS),
    refetchIntervalInBackground: true,
  })
}

export function useDongBoSePay() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiSend<ItemResponse<DongBoSePayKetQua>>('POST', '/sepay/dong-bo').then((r) => r.data),
    onSuccess: () =>
      Promise.all(['doi-soat-ck', 'so-quy', 'sepay'].map((p) => qc.invalidateQueries({ queryKey: [p] }))),
  })
}

/** Dòng tiền vào từ SePay trong khoảng ngày → luồng xem trước đối soát (như dòng của file sao kê). */
export const layGiaoDichSePay = (tuNgay: string, denNgay: string) =>
  apiGet<ItemResponse<DongSaoKeBody[]>>('/sepay/giao-dich', { tuNgay, denNgay }).then((r) => r.data)
