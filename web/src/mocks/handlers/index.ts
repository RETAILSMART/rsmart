import { heThongHandlers } from './heThong.ts'
import { sanPhamHandlers } from './sanPham.ts'

export const handlers = [...heThongHandlers, ...sanPhamHandlers]
