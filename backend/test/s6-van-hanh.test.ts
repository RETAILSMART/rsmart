/**
 * Phase 6 · S6 — vận hành AI trên MongoDB: validator nhận Cau_hinh.ai.cheDoHienThi / moHinhDuBao (DMC-23), chạy ngầm khóa
 * duyệt, mô hình chưa đạt bị chặn, /ai/van-hanh giống bản demo; bộ chạy AI: giờ chạy theo giờ VN, một lượt một lúc,
 * nhật ký không lộ chuỗi kết nối (INV-14), thứ Hai chạy thêm huấn luyện lại.
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAiRunner, isVnMonday, nextRunAt, scrub, type SpawnFn } from '../src/aiRunner.ts'
import { prepareFrozenAiOutputs } from '../src/devDatabase.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const CHU = 'CHU_CUA_HANG'
const TK = 'THU_KHO'

beforeAll(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rsmart-ai-s6-'))
  prepareFrozenAiOutputs(dir)
  be = await startBackend('rsmart_test_s6', { aiOutputDir: dir })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

describe('S6 — chế độ ngầm / hiện, mô hình: backend trả đúng như bản demo', () => {
  it('đổi chế độ, chạy ngầm khóa duyệt, mô hình chưa đạt bị chặn, vận hành', async () => {
    const gen = (
      (await t.same('GET', '/ai/de-xuat-giam-gia', CHU)).body as {
        meta: { envelope: { generatedAt: string } }
      }
    ).meta.envelope.generatedAt
    await t.same('PUT', '/cau-hinh/che-do-ai', TK, { module: 'AI-03', cheDo: 'NGAM' }) // không có quyền
    await t.same('PUT', '/cau-hinh/che-do-ai', CHU, { module: 'AI-09', cheDo: 'NGAM' }) // body sai
    const off = await t.same('PUT', '/cau-hinh/che-do-ai', CHU, { module: 'AI-03', cheDo: 'NGAM' })
    expect(off.body).toMatchObject({ data: { ai: { cheDoHienThi: { ai03: 'NGAM' } } } })
    await t.same('POST', '/ai/de-xuat/AI-03/duyet', CHU, {
      generatedAt: gen,
      maBanGhi: 'LH202610_0609',
      phanTramGiam: '10',
    })
    await t.same('GET', '/ai/de-xuat-giam-gia', TK) // nhân viên: rỗng khi ngầm
    await t.same('PUT', '/cau-hinh/che-do-ai', CHU, { module: 'AI-03', cheDo: 'HIEN' })
    await t.same('PUT', '/cau-hinh/mo-hinh-du-bao', CHU, {
      moHinhDuBao: 'lgb_retailsmart_sku_21d_v5_hd20270301.joblib',
    })
    await t.same('PUT', '/cau-hinh/mo-hinh-du-bao', CHU, { moHinhDuBao: null })
    await t.same('GET', '/ai/van-hanh', CHU)
    await t.same('POST', '/ai/chay', CHU, { loai: 'HANG_NGAY' }) // test: không có bộ chạy AI ở cả hai phía
    await t.same('GET', '/ai/tong-quan', CHU)
    expect(t.history).toEqual([
      '200 GET /ai/de-xuat-giam-gia',
      '403 PUT /cau-hinh/che-do-ai',
      '400 PUT /cau-hinh/che-do-ai',
      '200 PUT /cau-hinh/che-do-ai',
      '409 POST /ai/de-xuat/AI-03/duyet',
      '200 GET /ai/de-xuat-giam-gia',
      '200 PUT /cau-hinh/che-do-ai',
      '409 PUT /cau-hinh/mo-hinh-du-bao',
      '200 PUT /cau-hinh/mo-hinh-du-bao',
      '200 GET /ai/van-hanh',
      '409 POST /ai/chay',
      '200 GET /ai/tong-quan',
    ])
  })

  it('MongoDB lưu chế độ và nhật ký', async () => {
    const cfg = await be.db.collection('Cau_hinh').findOne({})
    expect(cfg?.ai.cheDoHienThi).toEqual({ ai03: 'HIEN' })
    const logs = await be.db.collection('Audit_log').find({ hanhDong: 'DOI_CHE_DO_AI' }).toArray()
    expect(logs.map((l) => l.sau)).toEqual([
      { module: 'AI-03', cheDo: 'NGAM' },
      { module: 'AI-03', cheDo: 'HIEN' },
    ])
  })
})

class FakeChild extends EventEmitter {
  stdout = new EventEmitter()
  stderr = new EventEmitter()
}

describe('S6 — bộ chạy AI', () => {
  it('giờ chạy kế tiếp theo giờ VN', () => {
    // 18/11/2026 01:00 giờ VN = 17/11 18:00Z → 02:00 VN cùng ngày = 17/11 19:00Z
    expect(nextRunAt('02:00', new Date('2026-11-17T18:00:00Z')).toISOString()).toBe(
      '2026-11-17T19:00:00.000Z',
    )
    // 03:00 VN đã qua 02:00 → hôm sau
    expect(nextRunAt('02:00', new Date('2026-11-17T20:00:00Z')).toISOString()).toBe(
      '2026-11-18T19:00:00.000Z',
    )
    expect(() => nextRunAt('25:00', new Date())).toThrow()
    expect(isVnMonday(new Date('2026-11-22T18:00:00Z'))).toBe(true) // 01:00 thứ Hai 23/11 giờ VN
  })

  it('một lượt một lúc; kết quả + nhật ký không lộ chuỗi kết nối', async () => {
    const children: FakeChild[] = []
    const calls: string[][] = []
    const spawnFn: SpawnFn = (_cmd, args) => {
      calls.push(args)
      const c = new FakeChild()
      children.push(c)
      return c as never
    }
    const r = createAiRunner({ rootDir: '/x', python: 'py', aiOutputDir: '/o', schedule: null, spawnFn })
    expect(r.start('HANG_NGAY', 'ND001')).toEqual({ batDau: true })
    expect(r.start('HANG_NGAY', 'ND001').batDau).toBe(false)
    expect(calls[0]).toEqual([path.join('ai', 'src', 'export_ai_outputs.py'), '--source', 'mongo'])
    children[0]?.stderr.emit('data', 'kết nối mongodb://rsmart_ai:matkhau@127.0.0.1:27020/rsmart thất bại\n')
    children[0]?.emit('close', 1)
    const s = r.status()
    expect([s.dangChay, s.thanhCong]).toEqual([false, false])
    expect(s.thongBao).not.toContain('matkhau')
    expect(s.thongBao).toContain('mongodb://***')
    expect(r.start('HUAN_LUYEN', 'ND001')).toEqual({ batDau: true })
    expect(calls[1]).toEqual([path.join('ai', 'src', 'retrain_real.py'), '--if-due', '--source', 'mongo'])
    children[1]?.emit('close', 0)
    expect(r.status().thanhCong).toBe(true)
    expect(r.status().lichHangNgay).toBeNull()
    r.stop()
  })

  it('RSMART_AI=off (máy chủ ít RAM): không hẹn giờ, "Chạy AI ngay" báo lý do, không gọi Python', () => {
    let goi = 0
    const spawnFn: SpawnFn = () => {
      goi++
      return new FakeChild() as never
    }
    const r = createAiRunner({
      rootDir: '/x',
      python: 'py',
      aiOutputDir: '/o',
      schedule: '02:00',
      tat: 'Lớp AI đang tắt',
      spawnFn,
    })
    expect(r.start('HANG_NGAY', 'ND001')).toEqual({ batDau: false, lyDo: 'Lớp AI đang tắt' })
    expect(goi).toBe(0)
    expect(r.status().lichHangNgay).toBeNull()
    expect(r.status().lanChayTiepTheo).toBeNull()
    r.stop()
  })

  it('máy chủ Render: AI chạy trên máy cửa hàng → báo lịch 02:00 + lần kế tiếp, không chạy Python', () => {
    let goi = 0
    const r = createAiRunner({
      rootDir: '/x',
      python: 'py',
      aiOutputDir: '/o',
      schedule: null,
      tat: 'AI chạy trên máy cửa hàng',
      lichMayCuaHang: '02:00',
      now: () => new Date('2026-12-11T03:41:00Z'), // 10:41 giờ VN
      spawnFn: () => (goi++, new FakeChild() as never),
    })
    expect(r.start('HANG_NGAY', 'ND001').batDau).toBe(false)
    expect(goi).toBe(0)
    expect(r.status()).toMatchObject({
      noiChay: 'MAY_CUA_HANG',
      lichHangNgay: '02:00',
      lanChayTiepTheo: '2026-12-11T19:00:00.000Z', // 02:00 ngày 12/12 giờ VN
    })
    r.stop()
  })

  it('hẹn giờ: báo lần chạy kế tiếp', () => {
    const r = createAiRunner({
      rootDir: '/x',
      python: 'py',
      aiOutputDir: '/o',
      schedule: '02:00',
      spawnFn: () => new FakeChild() as never,
      now: () => new Date('2026-11-17T18:00:00Z'),
    })
    expect(r.status().lanChayTiepTheo).toBe('2026-11-17T19:00:00.000Z')
    r.stop()
  })

  it('xóa mật khẩu khỏi nhật ký', () => {
    expect(scrub('uri=mongodb+srv://u:p@h/db password=abc')).toBe('uri=mongodb://*** password=***')
  })
})
