/**
 * Phase 6 · S3 — phương pháp dự báo chính AI-01 (Cau_hinh.ai.phuongPhapDuBao, DMC-22) trên MongoDB: validator nhận field
 * mới (ngày đổi là Date), chặn phương pháp chưa đạt điều kiện trên bảng điểm AI-01, lưu quy tắc kinh doanh không làm mất
 * lựa chọn; bản demo ↔ backend trả giống hệt. Bảng điểm lấy từ envelope AI-01 (bộ cố định 12/11 + bảng điểm thử).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prepareFrozenAiOutputs } from '../src/devDatabase.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const QL = 'QUAN_LY'
const CHU = 'CHU_CUA_HANG'
const TN = 'THU_NGAN'

beforeAll(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rsmart-ai-s3-'))
  prepareFrozenAiOutputs(dir)
  const file = path.join(dir, 'ai01_demand_forecast.json')
  const env = JSON.parse(readFileSync(file, 'utf8')) as { summary: Record<string, unknown> }
  env.summary.forecastMethod = 'BASELINE_MA14'
  env.summary.methodScoreboard = {
    weeks: 9,
    baseline: 'BASELINE_MA14',
    gate: { minWeeks: 8, maxWapeRatio: 0.95, maxAbsBiasPct: 5, coverageP90: [0.85, 0.95] },
    methods: {},
    eligibleMethods: ['MA14_THEO_THU'],
  }
  writeFileSync(file, JSON.stringify(env))
  be = await startBackend('rsmart_test_s3', { aiOutputDir: dir })
  t = await new Twin(be).init()
  t.resetDemo()
})
afterAll(async () => be?.close())

describe('S3 — phương pháp dự báo: backend trả đúng như bản demo', () => {
  it('chặn phương pháp chưa đạt, bật phương pháp đạt, giữ khi lưu quy tắc, về trung bình 14 ngày', async () => {
    await t.same('PUT', '/cau-hinh/phuong-phap-du-bao', QL, { phuongPhapDuBao: 'TSB' }) // chưa đạt
    await t.same('PUT', '/cau-hinh/phuong-phap-du-bao', TN, { phuongPhapDuBao: 'MA14_THEO_THU' }) // không có quyền
    await t.same('PUT', '/cau-hinh/phuong-phap-du-bao', QL, { phuongPhapDuBao: 'X' }) // body sai
    const on = await t.same('PUT', '/cau-hinh/phuong-phap-du-bao', QL, { phuongPhapDuBao: 'MA14_THEO_THU' })
    expect(on.body).toMatchObject({
      data: { ai: { phuongPhapDuBao: 'MA14_THEO_THU', nguoiDoiPhuongPhap: 'ND002' } },
    })
    const rules = (await t.same('GET', '/cau-hinh', CHU)).body as { data: { quyTacGiamGia: unknown } }
    const saved = await t.same('PUT', '/cau-hinh', CHU, {
      quyTacGiamGia: rules.data.quyTacGiamGia,
      tonKho: { soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 },
      ai: { soGioCanhBaoDuLieuCu: 48 },
    })
    expect(saved.body).toMatchObject({
      data: { ai: { soGioCanhBaoDuLieuCu: 48, phuongPhapDuBao: 'MA14_THEO_THU' } },
    })
    await t.same('GET', '/ai/du-bao', CHU)
    await t.same('PUT', '/cau-hinh/phuong-phap-du-bao', CHU, { phuongPhapDuBao: 'BASELINE_MA14' })
    expect(t.history).toEqual([
      '409 PUT /cau-hinh/phuong-phap-du-bao',
      '403 PUT /cau-hinh/phuong-phap-du-bao',
      '400 PUT /cau-hinh/phuong-phap-du-bao',
      '200 PUT /cau-hinh/phuong-phap-du-bao',
      '200 GET /cau-hinh',
      '200 PUT /cau-hinh',
      '200 GET /ai/du-bao',
      '200 PUT /cau-hinh/phuong-phap-du-bao',
    ])
  })

  it('MongoDB lưu đúng kiểu (ngày đổi là Date) và ghi nhật ký', async () => {
    const cfg = await be.db.collection('Cau_hinh').findOne({})
    expect(cfg?.ai).toMatchObject({ phuongPhapDuBao: 'BASELINE_MA14', nguoiDoiPhuongPhap: 'ND001' })
    expect(cfg?.ai.ngayDoiPhuongPhap).toBeInstanceOf(Date)
    const logs = await be.db.collection('Audit_log').find({ hanhDong: 'DOI_PHUONG_PHAP_DU_BAO' }).toArray()
    expect(logs.map((l) => l.sau)).toEqual([
      { phuongPhapDuBao: 'MA14_THEO_THU' },
      { phuongPhapDuBao: 'BASELINE_MA14' },
    ])
  })
})
