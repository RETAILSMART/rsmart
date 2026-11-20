/**
 * Bộ hóa đơn mẫu cho test AI (ai/tests/fixtures/rsmart_hoa_don_mau.json.gz) luôn khớp với hóa đơn mà POS hiện tại ghi:
 * sinh lại qua API (đồng hồ giả cố định từng thời điểm) và so với file đã commit. Đổi nghiệp vụ bán hàng làm lệch →
 * chạy `npm run fixtures:ai-hoa-don` rồi chạy lại test AI.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ENV } from '../src/config/env.ts'
import { sinhHoaDonMau } from '../src/test/aiHoaDonMau.ts'

const FILE = path.resolve(import.meta.dirname, '../../ai/tests/fixtures/rsmart_hoa_don_mau.json.gz')
const GHI = process.env.RSMART_GHI_HOA_DON_MAU === '1'
const env = ENV as { demoToday: string | null }
const demoToday = env.demoToday

afterEach(() => {
  vi.useRealTimers()
  env.demoToday = demoToday
})

describe('bộ hóa đơn mẫu cho AI (Phase 6 · S2)', () => {
  it(
    GHI
      ? 'ghi file mẫu'
      : 'file mẫu đúng bằng bản sinh từ API POS hiện tại — lệch thì chạy "npm run fixtures:ai-hoa-don"',
    async () => {
      // Đồng hồ hoàn toàn do kịch bản đặt (không dời theo VITE_DEMO_TODAY) → kết quả tất định
      env.demoToday = null
      vi.useFakeTimers({ toFake: ['Date'] })
      const data = await sinhHoaDonMau((iso) => vi.setSystemTime(new Date(iso)))
      const json = JSON.stringify(data)
      const hd = data.collections.Hoa_don as Array<{ trangThai: string; banOffline: boolean }>
      expect(hd.length).toBeGreaterThan(200)
      expect(hd.filter((h) => h.trangThai === 'DA_HUY')).toHaveLength(1)
      expect(hd.filter((h) => h.banOffline)).toHaveLength(1)
      expect(data.collections.Tra_hang).toHaveLength(2)
      if (GHI) {
        writeFileSync(FILE, gzipSync(json, { level: 9 }))
        return
      }
      expect(existsSync(FILE), `Chưa có ${FILE} — chạy npm run fixtures:ai-hoa-don`).toBe(true)
      const onDisk = gunzipSync(readFileSync(FILE)).toString('utf8')
      expect(
        onDisk === json,
        'Bộ hóa đơn mẫu lệch nghiệp vụ hiện tại: chạy `npm run fixtures:ai-hoa-don`',
      ).toBe(true)
    },
    120_000,
  )
})
