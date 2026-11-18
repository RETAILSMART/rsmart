/** Máy chủ chờ MongoDB khi mở máy (thay cho thoát lỗi + launchd chạy lại): thử lại, hết hạn thì báo lỗi, lỗi cấu hình báo ngay. */
import type { Db, MongoClient } from 'mongodb'
import { describe, expect, it } from 'vitest'
import { connectMongoCho } from '../src/install.ts'

const cfg = { mongoUri: 'mongodb://x', dbName: 'rsmart' }
const ok = { client: {} as MongoClient, db: {} as Db }
const chuaSan = () =>
  Promise.reject(new Error('Không kết nối được MongoDB của backend (MongoServerSelectionError).'))

describe('connectMongoCho', () => {
  it('MongoDB lên sau 2 lần thử → kết nối, ghi 2 dòng (đang chờ, đã kết nối)', async () => {
    let n = 0
    const logs: string[] = []
    const slept: number[] = []
    const conn = await connectMongoCho(cfg, {
      connect: () => (++n < 3 ? chuaSan() : Promise.resolve(ok)),
      sleep: async (ms) => void slept.push(ms),
      log: (m) => logs.push(m),
    })
    expect(conn).toBe(ok)
    expect(slept).toEqual([3000, 3000])
    expect(logs).toEqual([
      'MongoDB chưa sẵn sàng — chờ tối đa 120 giây…',
      'Đã kết nối MongoDB sau 6 giây chờ.',
    ])
  })

  it('quá thời gian chờ → báo lỗi kết nối (launchd chạy lại như trước)', async () => {
    let n = 0
    const err = await connectMongoCho(cfg, {
      timeoutMs: 9000,
      connect: () => (n++, chuaSan()),
      sleep: async () => undefined,
    }).catch((e: Error) => e)
    expect(String(err)).toContain('Không kết nối được MongoDB')
    expect(n).toBe(4) // lần đầu + 3 lần thử lại trong 9 giây
  })

  it('không phải replica set → báo ngay, không chờ', async () => {
    let n = 0
    const err = await connectMongoCho(cfg, {
      connect: () => (
        n++,
        Promise.reject(
          new Error(
            'Không kết nối được MongoDB của backend (MongoDB phải chạy replica set (giao dịch …)). Kiểm tra: …',
          ),
        )
      ),
      sleep: async () => undefined,
    }).catch((e: Error) => e)
    expect(String(err)).toContain('replica set')
    expect(n).toBe(1)
  })
})
