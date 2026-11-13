import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, CauHinh, CuaHang, ItemResponse } from '../../api/types.ts'
import { collection } from '../db.ts'
import { apiPath, authorize, errorResponse, simulateLatency } from './http.ts'

export const heThongHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<CuaHang> | ApiErrorBody>(
    apiPath('/cua-hang/hien-tai'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request)
      if (session instanceof Response) return session
      const [store] = await collection('Cua_hang')
      if (!store) return errorResponse(404, 'KHONG_TIM_THAY', 'Chưa có thông tin cửa hàng')
      return HttpResponse.json<ItemResponse<CuaHang>>({ data: store })
    },
  ),
  http.get<PathParams, DefaultBodyType, ItemResponse<CauHinh> | ApiErrorBody>(
    apiPath('/cau-hinh'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request)
      if (session instanceof Response) return session
      const [config] = await collection('Cau_hinh')
      if (!config) return errorResponse(404, 'KHONG_TIM_THAY', 'Chưa có cấu hình cửa hàng')
      return HttpResponse.json<ItemResponse<CauHinh>>({ data: config })
    },
  ),
]
