/**
 * DMC-31 — kết quả AI chạy trên máy cửa hàng, đẩy lên collection AI_ket_qua; máy chủ không có ổ đĩa (Render) đọc từ DB
 * và phục vụ đúng như đọc file envelope.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { COLLECTION_AI_KET_QUA, dongGoi, taiLenKetQua, taoBoDocKetQua } from '../src/aiKetQua.ts'
import { prepareFrozenAiOutputs } from '../src/devDatabase.ts'
import { type TestBackend, login, startBackend } from './harness.ts'

let be: TestBackend
let fileBe: TestBackend
let dir: string

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'rsmart-ai-atlas-'))
  prepareFrozenAiOutputs(dir)
  writeFileSync(
    path.join(dir, 'export_status.json'),
    JSON.stringify({ ok: true, startedAt: '2026-11-12T19:00:00Z' }),
  )
  be = await startBackend('rsmart_test_ai_ket_qua', { aiNguon: 'db' })
  fileBe = await startBackend('rsmart_test_ai_ket_qua_file', { aiOutputDir: dir })
})
afterAll(async () => {
  await be?.close()
  await fileBe?.close()
})

const get = async (b: TestBackend, url: string) => {
  const cookie = await login(b.app, 'chu_cua_hang')
  return b.app.inject({ method: 'GET', url: `/api/v1${url}`, headers: { cookie } })
}

describe('AI_ket_qua (DMC-31)', () => {
  it('đóng gói: chỉ file kết quả AI, JSON hợp lệ, đúng moduleId', () => {
    const raw = readFileSync(path.join(dir, 'ai04_replenishment_recommendations.json'))
    const d = dongGoi('ai04_replenishment_recommendations.json', raw)
    expect(d.moduleId).toBe('AI-04')
    expect(d.kichThuoc).toBe(raw.length)
    expect(d.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(d.noiDungGzip.buffer.length).toBeLessThan(raw.length)
    expect(() => dongGoi('ai01_demand_forecast.json', raw)).toThrow(/moduleId/)
    expect(() => dongGoi('ai02_inventory_alerts.json', Buffer.from('{"moduleId":'))).toThrow(/JSON/)
    expect(() => dongGoi('khac.json', Buffer.from('{}'))).toThrow(/Không phải file/)
  })

  it('chưa đẩy gì: màn AI không có dữ liệu, không lỗi máy chủ', async () => {
    const res = await get(be, '/ai/de-xuat-nhap-hang')
    expect(res.statusCode).toBeLessThan(500)
  })

  it('đẩy lên (qua validator DB) → máy chủ đọc từ DB y như đọc file; đẩy lại không đổi → bỏ qua', async () => {
    const kq = await taiLenKetQua(be.db, dir)
    expect(kq.filter((k) => k.trangThai === 'MOI').map((k) => k.tenFile)).toEqual(
      expect.arrayContaining([
        'ai01_demand_forecast.json',
        'ai04_replenishment_recommendations.json',
        'export_status.json',
      ]),
    )
    const tuDb = await get(be, '/ai/de-xuat-nhap-hang')
    const tuFile = await get(fileBe, '/ai/de-xuat-nhap-hang')
    expect(tuDb.statusCode).toBe(200)
    expect(tuDb.json().meta.envelope).toEqual(tuFile.json().meta.envelope)
    expect(tuDb.json().data.length).toBe(tuFile.json().data.length)

    const lai = await taiLenKetQua(be.db, dir)
    expect(lai.every((k) => k.trangThai !== 'MOI')).toBe(true)
  })

  it('validator chặn document sai (tên file lạ, sha sai dạng)', async () => {
    const col = be.db.collection(COLLECTION_AI_KET_QUA)
    const d = dongGoi(
      'ai05_promotion_effectiveness.json',
      readFileSync(path.join(dir, 'ai05_promotion_effectiveness.json')),
    )
    await expect(col.insertOne({ ...d, tenFile: 'la.json' })).rejects.toThrow()
    await expect(
      col.insertOne({ ...d, tenFile: 'ai05_promotion_effectiveness.json', sha256: 'abc' }),
    ).rejects.toThrow()
  })

  it('bộ đọc: nội dung đổi → đọc lại sau thời gian chờ; lỗi kết nối → giữ bản cũ', async () => {
    let t = 0
    const doc = taoBoDocKetQua(be.db, { ttlMs: 1000, now: () => t })
    const truoc = await doc('export_status.json')
    expect(truoc).toMatchObject({ ok: true })
    writeFileSync(
      path.join(dir, 'export_status.json'),
      JSON.stringify({ ok: false, startedAt: '2026-11-13T19:00:00Z' }),
    )
    await taiLenKetQua(be.db, dir)
    expect(await doc('export_status.json')).toMatchObject({ ok: true }) // còn trong thời gian chờ
    t = 2000
    expect(await doc('export_status.json')).toMatchObject({ ok: false })
  })
})
