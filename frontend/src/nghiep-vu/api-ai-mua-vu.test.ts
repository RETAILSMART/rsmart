/**
 * Phase 6 · S9 — lịch mùa vụ & bảng hệ số (chủ dự án chốt 19/11/2026): GET /ai/lich-mua-vu đọc summary.seasonality của
 * AI-01 (bộ dữ liệu sinh bởi lớp AI — test/aiS9Seasonality.json); PUT /cau-hinh/mua-vu sửa / bật tắt / khôi phục một mục
 * (DMC-29, có nhật ký, quyền duyệt AI). Mọi document ghi kiểm theo schema.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { AiDuBao, AiLichMuaVu, CauHinh, ItemResponse } from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { useS9Seasonality } from '../test/aiS9Sources.ts'
import { collection } from './db.ts'
import { setExtraDataSource } from './extraData.ts'
import { fixtureExtraSource } from './extraFixtures.ts'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
})

const lich = async () => (await apiGet<ItemResponse<AiLichMuaVu>>('/ai/lich-mua-vu')).data
const sua = (body: Record<string, unknown>) =>
  apiSend<ItemResponse<CauHinh>>('PUT', '/cau-hinh/mua-vu', body).then((r) => r.data)

async function loi(p: Promise<unknown>, status: number, code: string) {
  const e = await p.catch((x: unknown) => x)
  expect(e).toBeInstanceOf(ApiError)
  expect(e).toMatchObject({ status, code })
}

describe('Lịch mùa vụ (S9)', () => {
  it('lượt chạy AI cũ chưa có lịch → rỗng kèm lý do; sửa bảng bị chặn', async () => {
    const d = await lich()
    expect([d.lich, d.muc, d.apDung]).toEqual([[], [], false])
    expect(d.lyDo).toMatch(/chưa có lịch mùa vụ/)
    await loi(sua({ ma: 'MUA_NONG', bat: false }), 409, 'AI_CHUA_CO_LICH_MUA_VU')
  })

  it('lịch 60 ngày, nhóm hàng có tên, bảng hệ số ghi rõ khi nào áp dụng', async () => {
    await useS9Seasonality()
    const d = await lich()
    expect(d.apDung).toBe(true)
    expect(d.lich).toHaveLength(60)
    const nhaGiao = d.lich.find((x) => x.suKien.some((s) => s.ma === 'NHA_GIAO'))
    expect(nhaGiao?.nhom).toContainEqual({
      maDanhMuc: 'DM_KEO_SOCOLA',
      tenDanhMuc: 'Kẹo & Socola',
      phanTram: 20,
    })
    const byMa = new Map(d.muc.map((m) => [m.ma, m]))
    expect(byMa.get('MUA_NONG')).toMatchObject({ loai: 'MUA', khiNao: 'Tháng 5–8', bat: true, daSua: false })
    expect(byMa.get('MUA_LANH')?.khiNao).toBe('Tháng 12–2')
    expect(byMa.get('TET_NGUYEN_DAN')).toMatchObject({ loai: 'LE_TET', khiNao: '1/1 âm lịch' })
    expect(byMa.get('TET_NGUYEN_DAN')?.giaiDoan).toHaveLength(4)
    expect(byMa.get('MUNG_MOT_RAM')?.khiNao).toBe('Mùng 1 & 15 âm lịch hằng tháng')
    expect(byMa.get('MUA_LON')?.khiNao).toBe('Mưa ≥ 30 mm/ngày (theo dự báo)')
    expect(d.choChayLai).toBe(false)
    // summary gửi kèm các màn AI khác không mang lịch / lịch sử nặng
    const db = (await apiGet<ItemResponse<AiDuBao>>('/ai/du-bao')).data
    expect(db.meta.summary.seasonality).toEqual({ apDung: true, lyDo: null })
  })

  it('sửa hệ số mùa / giai đoạn lễ tết; tắt; khôi phục; có nhật ký; chờ chạy lại', async () => {
    await useS9Seasonality()
    await sua({ ma: 'MUA_MUA', heSo: [{ maDanhMuc: 'DM_MI_BUN_PHO', phanTram: 25 }] })
    await sua({
      ma: 'TRUNG_THU',
      giaiDoan: [
        { tu: -14, den: -1, ten: 'Mùa bánh', heSo: [{ maDanhMuc: 'DM_BANH_TRUYEN_THONG', phanTram: 120 }] },
      ],
    })
    await sua({ ma: 'MUA_MUA', bat: false }) // bật / tắt giữ hệ số đã sửa
    let d = await lich()
    const mm = d.muc.find((m) => m.ma === 'MUA_MUA')!
    expect(mm).toMatchObject({
      daSua: true,
      bat: false,
      heSo: [{ maDanhMuc: 'DM_MI_BUN_PHO', phanTram: 25 }],
    })
    expect(mm.macDinh.heSo).toContainEqual({ maDanhMuc: 'DM_DO_UONG', phanTram: -10 })
    expect(d.muc.find((m) => m.ma === 'TRUNG_THU')?.giaiDoan).toHaveLength(1)
    expect(d.choChayLai).toBe(true)
    const cfg = (await collection('Cau_hinh'))[0]!
    expect(cfg.ai.muaVu?.map((x) => x.ma).sort()).toEqual(['MUA_MUA', 'TRUNG_THU'])
    const logs = (await collection('Audit_log')).filter((a) => a.hanhDong === 'SUA_HE_SO_MUA_VU')
    expect(logs).toHaveLength(3)
    await sua({ ma: 'MUA_MUA', khoiPhuc: true })
    d = await lich()
    expect(d.muc.find((m) => m.ma === 'MUA_MUA')).toMatchObject({ daSua: false, bat: true })
  })

  it('kiểm dữ liệu và quyền', async () => {
    await useS9Seasonality()
    await loi(sua({ ma: 'KHONG_CO', bat: false }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(
      sua({ ma: 'MUA_NONG', heSo: [{ maDanhMuc: 'DM_KHONG_CO', phanTram: 5 }] }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await loi(
      sua({ ma: 'MUA_NONG', heSo: [{ maDanhMuc: 'DM_BIA', phanTram: 500 }] }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await loi(
      sua({
        ma: 'MUA_NONG',
        heSo: [
          { maDanhMuc: 'DM_BIA', phanTram: 5 },
          { maDanhMuc: 'DM_BIA', phanTram: 6 },
        ],
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await loi(sua({ ma: 'TET_NGUYEN_DAN', heSo: [] }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(
      sua({ ma: 'TET_NGUYEN_DAN', giaiDoan: [{ tu: 2, den: -2, ten: '', heSo: [] }] }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await sua({ ma: 'MUA_NONG', heSo: [{ maDanhMuc: '*', phanTram: -5 }] }) // '*' = mọi nhóm
    setDemoVaiTro('THU_NGAN')
    await loi(sua({ ma: 'MUA_NONG', bat: false }), 403, 'KHONG_CO_QUYEN')
  })
})
