import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import { isAi04ActionableStatus } from '../../domain/aiProposals.ts'
import type {
  AiCanhBaoTonKho,
  AiDeXuatGiamGia,
  AiDeXuatNhapNhom,
  AiDuBao,
  AiDuBaoMatHang,
  AiDuBaoNhom,
  PhuongPhapDuBao,
  AiEnvelopeMeta,
  AiHieuQuaKm,
  AiLichMuaVu,
  AiModuleId,
  AiSanPham,
  AiTongQuan,
  AiVanHanh,
  AiCheDo,
  AiModuleDeXuat,
  ApiErrorBody,
  DuyetNhapKetQua,
  ItemResponse,
  ListResponse,
  ListMeta,
} from '../../api/types.ts'
import { matchesQuery } from '../../domain/text.ts'
import { addDays, diffDays } from '../../domain/date.ts'
import { collection, find } from '../db.ts'
import {
  AI_FILES,
  type AiModule,
  type RawEnvelope,
  currentAiRunner,
  currentBackup,
  loadAi01History,
  loadAiFile,
  loadEnvelope,
} from '../extraData.ts'
import { canhBaoVanHanh, chapNhan, cheDoHieuLuc } from '../services/aiVanHanh.ts'
import { lichMuaVu } from '../services/muaVu.ts'
import type { DanhMucRecord } from '../records.ts'
import {
  AI_DUYET_COLLECTIONS,
  type AiRefData,
  canhBaoRows,
  deXuatGiamGiaRows,
  deXuatNhapRows,
  duyetDeXuatGiamGia,
  duyetDeXuatNhap,
  envelopeMeta,
  hieuQuaKmRows,
  isActionable,
  refIndex,
  tuChoiDeXuat,
} from '../services/ai.ts'
import {
  type MockSession,
  apiPath,
  authorize,
  badRequest,
  errorResponse,
  parseListParams,
  readJsonBody,
  runWrite,
  serverNow,
  serverToday,
} from './http.ts'
import { simulateLatency } from './http.ts'

const NAMES: Record<AiModuleId, string> = {
  'AI-01': 'Dự báo nhu cầu 7 ngày',
  'AI-02': 'Cảnh báo tồn kho',
  'AI-03': 'Đề xuất giảm giá',
  'AI-04': 'Đề xuất nhập hàng',
  'AI-05': 'Hiệu quả khuyến mại',
}

export async function loadRef(): Promise<AiRefData> {
  const [sanPham, donVi, tonKho, loHang, ncc, nccSanPham, phanHoi, nguoiDung, khuyenMai, cfg] =
    await Promise.all([
      collection('San_pham'),
      collection('Don_vi_tinh'),
      collection('Ton_kho'),
      collection('Lo_hang'),
      collection('Nha_cung_cap'),
      collection('NCC_San_pham'),
      collection('AI_phan_hoi'),
      collection('Nguoi_dung'),
      collection('Khuyen_mai'),
      collection('Cau_hinh'),
    ])
  return {
    sanPham,
    donVi,
    tonKho,
    loHang,
    ncc,
    nccSanPham,
    phanHoi,
    nguoiDung,
    khuyenMai,
    today: serverToday(),
    soNgayNgungBanTruocHSD: cfg[0]?.tonKho.soNgayNgungBanTruocHSD ?? 0,
  }
}

async function metaOf(env: RawEnvelope): Promise<AiEnvelopeMeta> {
  const cfg = (await collection('Cau_hinh'))[0]
  return envelopeMeta(env, cfg?.ai.soGioCanhBaoDuLieuCu ?? 36, serverNow())
}

const TEN_KET_QUA: Record<AiModule, string> = {
  'AI-01': 'dự báo nhu cầu',
  'AI-02': 'cảnh báo tồn kho',
  'AI-03': 'đề xuất giảm giá',
  'AI-04': 'đề xuất nhập hàng',
  'AI-05': 'hiệu quả khuyến mại',
}
const noOutput = (m: AiModule) =>
  errorResponse(
    404,
    'CHUA_CO_DAU_RA_AI',
    `Chưa có kết quả ${TEN_KET_QUA[m]} — AI tự chạy lúc 2 giờ sáng mỗi ngày.`,
  )

/** Sao lưu lỗi / quá 26 giờ chưa có bản mới / chưa chép ra ổ ngoài → chuông của chủ cửa hàng (chỉ máy chủ có sao lưu). */
async function canhBaoSaoLuu(): Promise<AiTongQuan['canhBaoVanHanh']> {
  const svc = await currentBackup()
  if (!svc) return []
  const st = await svc.status()
  const out: AiTongQuan['canhBaoVanHanh'] = []
  if (st.lanCuoi && !st.lanCuoi.thanhCong)
    out.push({
      ma: 'BACKUP_FAILED',
      mucDo: 'CAO',
      noiDung: `Sao lưu dữ liệu lỗi: ${st.lanCuoi.thongBao}`,
      link: '/thiet-lap/sao-luu',
    })
  else if (st.quaHan)
    out.push({
      ma: 'BACKUP_STALE',
      mucDo: 'CAO',
      noiDung: 'Quá 26 giờ chưa có bản sao lưu dữ liệu mới.',
      link: '/thiet-lap/sao-luu',
    })
  if (st.thuMucNgoai && !st.thuMucNgoaiSanSang)
    out.push({
      ma: 'BACKUP_COPY_MISSING',
      mucDo: 'TRUNG_BINH',
      noiDung: 'Chưa chép được bản sao lưu ra ổ ngoài (ổ chưa cắm?).',
      link: '/thiet-lap/sao-luu',
    })
  return out
}

/** Chế độ ngầm / hiện đang có hiệu lực của AI-02/03/04 (S6 — DMC-23). */
export async function cheDoNow() {
  return cheDoHieuLuc((await collection('Cau_hinh'))[0], await loadEnvelope('AI-01'))
}

const ngamResponse = (m: AiModuleDeXuat) =>
  errorResponse(
    409,
    'AI_DANG_CHAY_NGAM',
    `${m} đang chạy ngầm — bật "hiện đề xuất" ở AI › Vận hành AI trước khi duyệt / từ chối`,
  )

/** Tổng quan AI: trạng thái 5 module, số đề xuất chờ duyệt, số cảnh báo ưu tiên (chuông thông báo). */
export async function aiTongQuan(session: MockSession): Promise<AiTongQuan> {
  const ref = await loadRef()
  const modules = await Promise.all(
    (Object.keys(AI_FILES) as AiModule[]).map(async (m) => {
      const env = await loadEnvelope(m)
      return { moduleId: m, moduleName: NAMES[m], meta: env ? await metaOf(env) : null, env }
    }),
  )
  const env = (m: AiModule) => modules.find((x) => x.moduleId === m)?.env ?? null
  const cheDo = await cheDoNow()
  const hien = (m: AiModuleDeXuat) => cheDo[m].cheDo === 'HIEN'
  const e4 = hien('AI-04') ? env('AI-04') : null
  const e3 = hien('AI-03') ? env('AI-03') : null
  const e2 = hien('AI-02') ? env('AI-02') : null
  const [status, theoDoi] = await Promise.all([
    loadAiFile('export_status.json'),
    loadAiFile('ai_monitoring.json'),
  ])
  return {
    modules: modules.map(({ env: _e, ...rest }) => (void _e, rest)),
    choDuyet: {
      nhapHang: e4 ? deXuatNhapRows(e4, ref, session.can('GIA_VON_XEM')).filter(isActionable).length : 0,
      giamGia: e3 ? deXuatGiamGiaRows(e3, ref, false).filter((r) => !r.phanHoi && r.maSKU).length : 0,
    },
    canhBaoUuTien: e2
      ? canhBaoRows(e2, ref).filter(
          (r) => r.alertLevel === 'OUT_OF_STOCK' || r.alertLevel === 'STOCKOUT_RISK',
        ).length
      : 0,
    cheDo,
    canhBaoVanHanh: [
      ...(session.can('AI_DUYET')
        ? canhBaoVanHanh(
            status,
            modules.map((m) => ({ moduleId: m.moduleId, meta: m.meta })),
            theoDoi,
          )
        : []),
      ...(session.can('CAU_HINH_SUA') ? await canhBaoSaoLuu() : []),
    ],
  }
}

/** Phương pháp dự báo chính + bảng điểm phương pháp (Phase 6 · S3) từ summary AI-01. */
function phuongPhapVaBangDiem(env: RawEnvelope): Pick<AiDuBao, 'phuongPhap' | 'phuongPhapTen' | 'bangDiem'> {
  const s = env.summary
  const labels = (s.methodLabels ?? {}) as Record<string, string>
  const phuongPhap = typeof s.forecastMethod === 'string' ? s.forecastMethod : 'LGBM'
  const sb = s.methodScoreboard as
    | {
        weeks: number
        gate: { minWeeks: number; maxWapeRatio: number; maxAbsBiasPct: number; coverageP90: [number, number] }
        methods: Record<
          string,
          {
            label: string
            wapeFastMedium: number | null
            biasPct: number | null
            coverageP90: number | null
            ratioToBaseline: number | null
            eligible: boolean
            reasons: string[]
          }
        >
        eligibleMethods: PhuongPhapDuBao[]
      }
    | null
    | undefined
  return {
    phuongPhap,
    phuongPhapTen: labels[phuongPhap] ?? (phuongPhap === 'LGBM' ? 'Mô hình LightGBM' : phuongPhap),
    bangDiem: sb
      ? {
          soTuan: sb.weeks,
          dieuKien: {
            soTuanToiThieu: sb.gate.minWeeks,
            tyLeWapeToiDa: sb.gate.maxWapeRatio,
            lechToiDaPhanTram: sb.gate.maxAbsBiasPct,
            doPhuP90: sb.gate.coverageP90,
          },
          phuongPhap: Object.entries(sb.methods).map(([ma, m]) => ({
            ma: ma as PhuongPhapDuBao,
            ten: m.label,
            wape: m.wapeFastMedium,
            lechPhanTram: m.biasPct,
            doPhuP90: m.coverageP90,
            tyLeSoVoiTb14: m.ratioToBaseline,
            datDieuKien: m.eligible,
            lyDo: m.reasons,
          })),
          datDieuKien: sb.eligibleMethods,
        }
      : null,
  }
}

/**
 * Lịch sử bán hiển thị cạnh dự báo AI-01. Phase 6 · S2: AI-01 chạy trên hóa đơn thật (summary.salesHistory) → 28 ngày
 * tới ngày dữ liệu cuối của AI-01, cộng từ hóa đơn hoàn thành (đọc theo ngày — có index); chưa có hóa đơn → lịch sử mô
 * phỏng mà mô hình dùng để huấn luyện. S8 (19/11/2026): đang khởi động → 28 ngày AI-01 gửi kèm (mô phỏng + hóa đơn).
 */
async function ai01History(env: RawEnvelope): Promise<{
  nguonLichSu: 'HOA_DON' | 'MO_PHONG' | 'KHOI_DONG'
  hist: { tuNgay: string; soNgay: number; sku: Record<string, number[]> } | null
}> {
  // S8: khởi động — AI-01 gửi kèm 28 ngày lịch sử (mô phỏng gần đây + hóa đơn thật) trong summary.recentHistory
  const recent = env.summary.recentHistory as
    { tuNgay: string; soNgay: number; sku: Record<string, number[]> } | undefined
  if (recent?.sku) return { nguonLichSu: 'KHOI_DONG', hist: recent }
  const real = (env.summary.salesHistory as { source?: string } | undefined)?.source === 'RSMART_HOA_DON'
  if (real && env.dataAsOf) {
    const tuNgay = addDays(env.dataAsOf, -27)
    const sku: Record<string, number[]> = {}
    for (const h of await find('Hoa_don', {
      trangThai: 'HOAN_THANH',
      ngayNghiepVu: { gte: tuNgay, lte: env.dataAsOf },
    })) {
      const i = diffDays(h.ngayNghiepVu, tuNgay)
      for (const l of h.chiTiet) {
        const arr = (sku[l.maSKU] ??= Array.from({ length: 28 }, () => 0))
        arr[i] = Math.round(((arr[i] ?? 0) + Number(l.soLuongQuyDoi)) * 100) / 100
      }
    }
    return { nguonLichSu: 'HOA_DON', hist: { tuNgay, soNgay: 28, sku } }
  }
  const h = await loadAi01History()
  return {
    nguonLichSu: 'MO_PHONG',
    hist: h
      ? { tuNgay: h.tuNgay, soNgay: h.sku[Object.keys(h.sku)[0] ?? '']?.length ?? 0, sku: h.sku }
      : null,
  }
}

/** Dự báo 7 ngày tới gộp theo nhóm hàng cấp 1 + mặt hàng bán nhiều nhất của từng nhóm (màn Dự báo nhu cầu). */
function duBaoTheoNhom(
  env: RawEnvelope,
  ix: ReturnType<typeof refIndex>,
  danhMuc: readonly DanhMucRecord[],
  hist: { tuNgay: string; soNgay: number; sku: Record<string, number[]> } | null,
): AiDuBaoNhom[] {
  const cha = new Map(danhMuc.map((d) => [d.maDanhMuc, d]))
  const l1 = (ma: string) => {
    let c = cha.get(ma)
    while (c?.maDanhMucCha) c = cha.get(c.maDanhMucCha) ?? undefined
    return c ?? null
  }
  const r2 = (v: number) => Math.round(v * 100) / 100
  const sku = new Map<string, { units: number; base: number; weighted: number }>()
  for (const r of env.records) {
    const h = Number(r.horizon)
    if (!(h >= 1 && h <= 7)) continue
    const m = ix.newCode(r.sku)
    if (!m) continue
    const e = Number(r.expectedUnits) || 0
    const base = typeof r.baseExpectedUnits === 'number' ? r.baseExpectedUnits : null
    const cur = sku.get(m) ?? { units: 0, base: 0, weighted: 0 }
    cur.units += e
    if (base !== null) {
      cur.base += base
      cur.weighted += e
    }
    sku.set(m, cur)
  }
  const groups = new Map<string, AiDuBaoNhom & { _base: number; _wt: number }>()
  for (const [maSKU, v] of sku) {
    const sp = ix.product.get(maSKU)
    if (!sp) continue
    const g1 = l1(sp.maDanhMuc)
    if (!g1) continue
    const series = hist?.sku[maSKU]
    const daBan = series ? r2(series.slice(-7).reduce((s, x) => s + x, 0)) : null
    const coTheBan = ix.coTheBan(maSKU)
    const it: AiDuBaoMatHang = {
      maSKU,
      tenSanPham: sp.tenSanPham,
      tenDonVi: ix.donVi(maSKU)?.tenDonVi ?? sp.maDonVi,
      duBao7Ngay: r2(v.units),
      daBan7Ngay: daBan,
      doanhThu7Ngay: Math.round(v.units * sp.giaBan),
      coTheBan,
      coTheThieu: coTheBan !== null && Number(coTheBan) < v.units,
    }
    const g = groups.get(g1.maDanhMuc) ?? {
      maDanhMuc: g1.maDanhMuc,
      tenDanhMuc: g1.tenDanhMuc,
      soMatHang: 0,
      doanhThu7Ngay: 0,
      doanhThu7NgayQua: hist ? 0 : null,
      thayDoiPct: null,
      muaVuPct: null,
      soMatHangCoTheThieu: 0,
      matHang: [],
      _base: 0,
      _wt: 0,
    }
    g.soMatHang++
    g.doanhThu7Ngay += it.doanhThu7Ngay
    if (g.doanhThu7NgayQua !== null && daBan !== null) g.doanhThu7NgayQua += Math.round(daBan * sp.giaBan)
    if (it.coTheThieu) g.soMatHangCoTheThieu++
    g._base += v.base
    g._wt += v.weighted
    g.matHang.push(it)
    groups.set(g1.maDanhMuc, g)
  }
  return [...groups.values()]
    .map(({ _base, _wt, ...g }) => ({
      ...g,
      thayDoiPct: g.doanhThu7NgayQua
        ? Math.round(((g.doanhThu7Ngay - g.doanhThu7NgayQua) / g.doanhThu7NgayQua) * 100)
        : null,
      muaVuPct: _base > 0 ? Math.round((_wt / _base - 1) * 100) : null,
      matHang: g.matHang.sort((a, b) => b.doanhThu7Ngay - a.doanhThu7Ngay).slice(0, 10),
    }))
    .sort((a, b) => b.doanhThu7Ngay - a.doanhThu7Ngay)
}

export const aiHandlers = [
  http.get<PathParams, DefaultBodyType, ItemResponse<AiTongQuan> | ApiErrorBody>(
    apiPath('/ai/tong-quan'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'AI_XEM' })
      if (session instanceof Response) return session
      return HttpResponse.json<ItemResponse<AiTongQuan>>({ data: await aiTongQuan(session) })
    },
  ),

  // AI-01
  http.get<PathParams, DefaultBodyType, ItemResponse<AiDuBao> | ApiErrorBody>(
    apiPath('/ai/du-bao'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'AI_XEM' })
      if (session instanceof Response) return session
      const env = await loadEnvelope('AI-01')
      if (!env) return noOutput('AI-01')
      const maSKU = new URL(request.url).searchParams.get('maSKU') || null
      const ref = await loadRef()
      const ix = refIndex(ref)
      const store = (env.summary.storeDailyExpectedUnits ?? {}) as Record<string, number>
      const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i))
      const { nguonLichSu, hist } = await ai01History(env)
      const histDays = hist ? days(hist.tuNgay, hist.soNgay) : []
      let sku: AiDuBao['sku'] = null
      if (maSKU) {
        const sp = ix.product.get(maSKU)
        if (!sp) return errorResponse(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không có hàng ${maSKU}`)
        const byDate = new Map<
          string,
          {
            expectedUnits: number
            operationalUnits: number
            modelExpectedUnits: number | null
            p90: number | null
          }
        >()
        for (const r of env.records) {
          if (ix.newCode(r.sku) !== maSKU) continue
          const d = String(r.forecastDate)
          const cur = byDate.get(d) ?? {
            expectedUnits: 0,
            operationalUnits: 0,
            modelExpectedUnits: 0,
            p90: 0,
          }
          const m = r.modelExpectedUnits
          const p90 = typeof r.p90 === 'number' ? r.p90 : null
          byDate.set(d, {
            p90: p90 !== null && cur.p90 !== null ? Math.round((cur.p90 + p90) * 100) / 100 : null,
            expectedUnits: Math.round((cur.expectedUnits + Number(r.expectedUnits)) * 100) / 100,
            operationalUnits: cur.operationalUnits + Number(r.operationalUnits),
            // Chỉ có khi dự báo chính là baseline (mô hình chạy song song để so)
            modelExpectedUnits:
              typeof m === 'number' && cur.modelExpectedUnits !== null
                ? Math.round((cur.modelExpectedUnits + m) * 100) / 100
                : null,
          })
        }
        const series = hist?.sku[maSKU] ?? []
        sku = {
          maSKU,
          tenSanPham: sp.tenSanPham,
          donVi: ix.donVi(maSKU),
          lichSu: histDays.map((ngay, i) => ({ ngay, soLuong: series[i] ?? 0 })),
          duBao: [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([ngay, v]) => ({ ngay, ...v })),
        }
      }
      return HttpResponse.json<ItemResponse<AiDuBao>>({
        data: {
          meta: await metaOf(env),
          nguonLichSu,
          nhom: duBaoTheoNhom(env, ix, await collection('Danh_muc'), hist),
          ...phuongPhapVaBangDiem(env),
          cuaHang: Object.entries(store)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([ngay, v]) => ({ ngay, expectedUnits: Math.round(v * 10) / 10 })),
          lichSuCuaHang: histDays.map((ngay, i) => ({
            ngay,
            soLuong: Math.round(Object.values(hist?.sku ?? {}).reduce((s, arr) => s + (arr[i] ?? 0), 0)),
          })),
          sku,
        },
      })
    },
  ),

  // AI-02
  http.get<
    PathParams,
    DefaultBodyType,
    | ListResponse<
        AiCanhBaoTonKho,
        ListMeta & {
          envelope: AiEnvelopeMeta
          tongHop: Record<string, number>
          tongHopPhu: Record<string, number>
          cheDo: { cheDo: AiCheDo; macDinh: boolean }
        }
      >
    | ApiErrorBody
  >(apiPath('/ai/canh-bao-ton-kho'), async ({ request }) => {
    await simulateLatency()
    const session = await authorize(request, { quyen: 'AI_XEM' })
    if (session instanceof Response) return session
    const env = await loadEnvelope('AI-02')
    if (!env) return noOutput('AI-02')
    const search = new URL(request.url).searchParams
    const page = parseListParams(search)
    if ('error' in page) return badRequest(page.error)
    const muc = search.get('mucDo') || undefined
    const phu = search.get('canhBaoPhu') || undefined
    const q = (search.get('q') ?? '').trim()
    const cheDo = (await cheDoNow())['AI-02']
    // Chạy ngầm: chỉ người duyệt AI xem (để so với thực tế), nhân viên khác chưa thấy
    const all = cheDo.cheDo === 'NGAM' && !session.can('AI_DUYET') ? [] : canhBaoRows(env, await loadRef())
    const tongHop: Record<string, number> = {}
    const tongHopPhu: Record<string, number> = {}
    for (const r of all) {
      tongHop[r.alertLevel] = (tongHop[r.alertLevel] ?? 0) + 1
      for (const a of r.canhBaoPhu) tongHopPhu[a.loai] = (tongHopPhu[a.loai] ?? 0) + 1
    }
    const rows = all.filter(
      (r) =>
        (!muc || r.alertLevel === muc) &&
        (!phu || r.canhBaoPhu.some((a) => a.loai === phu)) &&
        (!q || matchesQuery(`${r.maSKU ?? ''} ${r.maBanGhi} ${r.tenSanPham}`, q)),
    )
    return HttpResponse.json({
      data: rows.slice(page.currentItem, page.currentItem + page.pageSize),
      meta: {
        total: rows.length,
        pageSize: page.pageSize,
        currentItem: page.currentItem,
        envelope: await metaOf(env),
        tongHop,
        tongHopPhu,
        cheDo,
      },
    })
  }),

  // AI-04
  http.get<
    PathParams,
    DefaultBodyType,
    | (ItemResponse<AiDeXuatNhapNhom[]> & {
        meta: { envelope: AiEnvelopeMeta; cheDo: { cheDo: AiCheDo; macDinh: boolean } }
      })
    | ApiErrorBody
  >(apiPath('/ai/de-xuat-nhap-hang'), async ({ request }) => {
    await simulateLatency()
    const session = await authorize(request, { quyen: 'AI_XEM' })
    if (session instanceof Response) return session
    const env = await loadEnvelope('AI-04')
    if (!env) return noOutput('AI-04')
    const cheDo = new URL(request.url).searchParams.get('cheDo') ?? 'can-nhap'
    const withCost = session.can('GIA_VON_XEM')
    const ref = await loadRef()
    const cheDoAi = (await cheDoNow())['AI-04']
    const hidden = cheDoAi.cheDo === 'NGAM' && !session.can('AI_DUYET')
    const rows = (hidden ? [] : deXuatNhapRows(env, ref, withCost)).filter((r) =>
      cheDo === 'tat-ca'
        ? true
        : cheDo === 'da-xu-ly'
          ? Boolean(r.phanHoi)
          : isAi04ActionableStatus(r.status),
    )
    const groups = new Map<string, AiDeXuatNhapNhom>()
    for (const r of rows) {
      const key = r.maNhaCungCap ?? '_'
      const ncc = r.maNhaCungCap ? ref.ncc.find((n) => n.maNhaCungCap === r.maNhaCungCap) : undefined
      const g = groups.get(key) ?? {
        maNhaCungCap: r.maNhaCungCap,
        tenNhaCungCap: r.tenNhaCungCap ?? 'Chưa có nhà cung cấp',
        dangHopTac: ncc?.dangHopTac ?? false,
        records: [],
        ...(withCost ? { tongTien: 0, tongLaiGopCoTheMat: 0 } : {}),
      }
      g.records.push(r)
      if (withCost && isAi04ActionableStatus(r.status) && !r.phanHoi) {
        g.tongTien = (g.tongTien ?? 0) + (r.estimatedOrderCost ?? 0)
        g.tongLaiGopCoTheMat = (g.tongLaiGopCoTheMat ?? 0) + (r.priorityScoreVnd ?? 0)
      }
      groups.set(key, g)
    }
    // Mức ưu tiên cao nhất của NCC → lãi gộp có thể mất (rủi ro × biên, S4 — không giới hạn ngân sách)
    const data = [...groups.values()].sort(
      (a, b) =>
        (a.records[0]?.priorityRank ?? 0) - (b.records[0]?.priorityRank ?? 0) ||
        (b.tongLaiGopCoTheMat ?? 0) - (a.tongLaiGopCoTheMat ?? 0),
    )
    return HttpResponse.json({ data, meta: { envelope: await metaOf(env), cheDo: cheDoAi } })
  }),
  http.post<PathParams, DefaultBodyType, ItemResponse<DuyetNhapKetQua> | ApiErrorBody>(
    apiPath('/ai/de-xuat/AI-04/duyet'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      const chiTiet = body?.chiTiet
      if (
        !body ||
        typeof body.generatedAt !== 'string' ||
        !Array.isArray(chiTiet) ||
        !chiTiet.every(
          (c) =>
            c && typeof c === 'object' && typeof c.maBanGhi === 'string' && typeof c.soLuong === 'string',
        )
      )
        return badRequest('Body cần generatedAt, chiTiet[{maBanGhi, soLuong}]')
      const env = await loadEnvelope('AI-04')
      if (!env) return noOutput('AI-04')
      if ((await cheDoNow())['AI-04'].cheDo === 'NGAM') return ngamResponse('AI-04')
      const input = {
        generatedAt: body.generatedAt,
        chiTiet: (chiTiet as Array<{ maBanGhi: string; soLuong: string }>).map((c) => ({
          maBanGhi: c.maBanGhi,
          soLuong: c.soLuong,
        })),
        ghiChu: typeof body.ghiChu === 'string' ? body.ghiChu : null,
      }
      const out = await runWrite(request, 'AI_DUYET', AI_DUYET_COLLECTIONS, (tx, ctx) =>
        duyetDeXuatNhap(tx, ctx, env, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<DuyetNhapKetQua>>({ data: out.result }, { status: 201 })
    },
  ),

  // AI-03
  http.get<
    PathParams,
    DefaultBodyType,
    | (ItemResponse<AiDeXuatGiamGia[]> & {
        meta: { envelope: AiEnvelopeMeta; cheDo: { cheDo: AiCheDo; macDinh: boolean } }
      })
    | ApiErrorBody
  >(apiPath('/ai/de-xuat-giam-gia'), async ({ request }) => {
    await simulateLatency()
    const session = await authorize(request, { quyen: 'AI_XEM' })
    if (session instanceof Response) return session
    const env = await loadEnvelope('AI-03')
    if (!env) return noOutput('AI-03')
    const cheDo = (await cheDoNow())['AI-03']
    const hidden = cheDo.cheDo === 'NGAM' && !session.can('AI_DUYET')
    return HttpResponse.json({
      data: hidden ? [] : deXuatGiamGiaRows(env, await loadRef(), session.can('GIA_VON_XEM')),
      meta: { envelope: await metaOf(env), cheDo },
    })
  }),
  http.post<PathParams, DefaultBodyType, ItemResponse<{ maKhuyenMai: string }> | ApiErrorBody>(
    apiPath('/ai/de-xuat/AI-03/duyet'),
    async ({ request }) => {
      await simulateLatency()
      const body = await readJsonBody(request)
      if (
        !body ||
        typeof body.generatedAt !== 'string' ||
        typeof body.maBanGhi !== 'string' ||
        typeof body.phanTramGiam !== 'string'
      )
        return badRequest('Body cần generatedAt, maBanGhi, phanTramGiam')
      const env = await loadEnvelope('AI-03')
      if (!env) return noOutput('AI-03')
      if ((await cheDoNow())['AI-03'].cheDo === 'NGAM') return ngamResponse('AI-03')
      const input = {
        generatedAt: body.generatedAt,
        maBanGhi: body.maBanGhi,
        phanTramGiam: body.phanTramGiam,
      }
      const out = await runWrite(request, 'AI_DUYET', AI_DUYET_COLLECTIONS, (tx, ctx) =>
        duyetDeXuatGiamGia(tx, ctx, env, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<{ maKhuyenMai: string }>>(
        { data: { maKhuyenMai: out.result.maKhuyenMai } },
        { status: 201 },
      )
    },
  ),
  http.post<{ moduleId: string }, DefaultBodyType, ItemResponse<{ soDeXuat: number }> | ApiErrorBody>(
    apiPath('/ai/de-xuat/:moduleId/tu-choi'),
    async ({ request, params }) => {
      await simulateLatency()
      const m = params.moduleId as AiModule
      if (m !== 'AI-03' && m !== 'AI-04') return badRequest('Chỉ từ chối được đề xuất AI-03 / AI-04')
      const body = await readJsonBody(request)
      const ma = body?.maBanGhi
      if (
        !body ||
        typeof body.generatedAt !== 'string' ||
        typeof body.lyDo !== 'string' ||
        !Array.isArray(ma) ||
        !ma.every((x) => typeof x === 'string')
      )
        return badRequest('Body cần generatedAt, maBanGhi[], lyDo')
      const env = await loadEnvelope(m)
      if (!env) return noOutput(m)
      if ((await cheDoNow())[m].cheDo === 'NGAM') return ngamResponse(m)
      const input = { generatedAt: body.generatedAt, maBanGhi: ma as string[], lyDo: body.lyDo }
      const out = await runWrite(request, 'AI_DUYET', AI_DUYET_COLLECTIONS, (tx, ctx) =>
        tuChoiDeXuat(tx, ctx, env, input),
      )
      if (out instanceof Response) return out
      return HttpResponse.json<ItemResponse<{ soDeXuat: number }>>({
        data: { soDeXuat: input.maBanGhi.length },
      })
    },
  ),

  // S9 — lịch mùa vụ 60 ngày + bảng hệ số (mặc định ghép phần chủ cửa hàng đã sửa)
  http.get<PathParams, DefaultBodyType, ItemResponse<AiLichMuaVu> | ApiErrorBody>(
    apiPath('/ai/lich-mua-vu'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'AI_XEM' })
      if (session instanceof Response) return session
      const [env, cfg, danhMuc] = await Promise.all([
        loadEnvelope('AI-01'),
        collection('Cau_hinh'),
        collection('Danh_muc'),
      ])
      return HttpResponse.json<ItemResponse<AiLichMuaVu>>({
        data: { meta: env ? await metaOf(env) : null, ...lichMuaVu(env, cfg[0], danhMuc) },
      })
    },
  ),

  // S6 — vận hành AI: chế độ, lượt chạy, kết quả chạy cuối, theo dõi (ai_monitoring.json), tỷ lệ chấp nhận
  http.get<PathParams, DefaultBodyType, ItemResponse<AiVanHanh> | ApiErrorBody>(
    apiPath('/ai/van-hanh'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'AI_XEM' })
      if (session instanceof Response) return session
      const [status, theoDoi, runner, phanHoi, cfg] = await Promise.all([
        loadAiFile('export_status.json'),
        loadAiFile('ai_monitoring.json'),
        currentAiRunner(),
        collection('AI_phan_hoi'),
        collection('Cau_hinh'),
      ])
      const modules = (status?.modules ?? {}) as Record<string, { ok: boolean; error?: string }>
      return HttpResponse.json<ItemResponse<AiVanHanh>>({
        data: {
          cheDo: await cheDoNow(),
          luotChay: runner ? runner.status() : null,
          ketQuaChayCuoi: status
            ? {
                ok: status.ok === true,
                startedAt: typeof status.startedAt === 'string' ? status.startedAt : null,
                finishedAt: typeof status.finishedAt === 'string' ? status.finishedAt : null,
                // lỗi chi tiết (đường dẫn, traceback) chỉ cho người duyệt AI
                modules: Object.fromEntries(
                  Object.entries(modules).map(([k, v]) => [
                    k,
                    session.can('AI_DUYET') ? { ok: v.ok, error: v.error } : { ok: v.ok },
                  ]),
                ),
              }
            : null,
          theoDoi,
          chapNhan: chapNhan(phanHoi, serverNow()),
          moHinhDuBao: cfg[0]?.ai.moHinhDuBao ?? null,
        },
      })
    },
  ),
  http.post<PathParams, DefaultBodyType, ItemResponse<{ batDau: boolean }> | ApiErrorBody>(
    apiPath('/ai/chay'),
    async ({ request }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'AI_DUYET' })
      if (session instanceof Response) return session
      const body = await readJsonBody(request)
      const loai = body?.loai ?? 'HANG_NGAY'
      if (loai !== 'HANG_NGAY' && loai !== 'HUAN_LUYEN')
        return badRequest('loai phải là HANG_NGAY hoặc HUAN_LUYEN')
      const runner = await currentAiRunner()
      if (!runner)
        return errorResponse(
          409,
          'AI_KHONG_CHAY_DUOC',
          'Bản demo không chạy được lớp AI — chạy trên máy chủ backend (cd backend && npm run dev)',
        )
      const r = runner.start(loai, session.nguoiDung.maNguoiDung)
      if (!r.batDau) return errorResponse(409, 'AI_DANG_CHAY', r.lyDo ?? 'Đang có một lượt chạy AI')
      return HttpResponse.json<ItemResponse<{ batDau: boolean }>>({ data: { batDau: true } }, { status: 202 })
    },
  ),

  // AI-05
  http.get<
    PathParams,
    DefaultBodyType,
    (ItemResponse<AiHieuQuaKm[]> & { meta: { envelope: AiEnvelopeMeta } }) | ApiErrorBody
  >(apiPath('/ai/hieu-qua-khuyen-mai'), async ({ request }) => {
    await simulateLatency()
    const session = await authorize(request, { quyen: 'AI_XEM' })
    if (session instanceof Response) return session
    const env = await loadEnvelope('AI-05')
    if (!env) return noOutput('AI-05')
    return HttpResponse.json({
      data: hieuQuaKmRows(env, await loadRef()),
      meta: { envelope: await metaOf(env) },
    })
  }),

  // Tab AI trong chi tiết hàng hóa
  http.get<{ maSKU: string }, DefaultBodyType, ItemResponse<AiSanPham> | ApiErrorBody>(
    apiPath('/ai/san-pham/:maSKU'),
    async ({ request, params }) => {
      await simulateLatency()
      const session = await authorize(request, { quyen: 'AI_XEM' })
      if (session instanceof Response) return session
      const [ref, e1, e2, e3, e4] = await Promise.all([
        loadRef(),
        loadEnvelope('AI-01'),
        loadEnvelope('AI-02'),
        loadEnvelope('AI-03'),
        loadEnvelope('AI-04'),
      ])
      const h1 = e1 ? await ai01History(e1) : null
      const hist = h1?.hist ?? null
      const ix = refIndex(ref)
      if (!ix.product.has(params.maSKU))
        return errorResponse(404, 'KHONG_TIM_THAY_SAN_PHAM', `Không có hàng ${params.maSKU}`)
      let duBao: AiSanPham['duBao'] = null
      if (e1) {
        const recs = e1.records.filter((r) => ix.newCode(r.sku) === params.maSKU)
        if (recs.length) {
          const from = hist?.tuNgay
          const series = hist?.sku[params.maSKU] ?? []
          duBao = {
            maSKU: params.maSKU,
            tenSanPham: ix.product.get(params.maSKU)?.tenSanPham ?? params.maSKU,
            donVi: ix.donVi(params.maSKU),
            lichSu:
              from && hist
                ? Array.from({ length: hist.soNgay }, (_, i) => ({
                    ngay: addDays(from, i),
                    soLuong: series[i] ?? 0,
                  }))
                : [],
            duBao: recs
              .map((r) => ({
                ngay: String(r.forecastDate),
                expectedUnits: Number(r.expectedUnits),
                operationalUnits: Number(r.operationalUnits),
                modelExpectedUnits: typeof r.modelExpectedUnits === 'number' ? r.modelExpectedUnits : null,
                p90: typeof r.p90 === 'number' ? r.p90 : null,
              }))
              .sort((a, b) => a.ngay.localeCompare(b.ngay)),
          }
        }
      }
      const withCost = session.can('GIA_VON_XEM')
      return HttpResponse.json<ItemResponse<AiSanPham>>({
        data: {
          duBao,
          duBaoMeta: e1 ? await metaOf(e1) : null,
          duBaoNguonLichSu: h1?.nguonLichSu ?? null,
          duBaoPhuongPhap:
            e1 && typeof e1.summary.forecastMethod === 'string'
              ? e1.summary.forecastMethod
              : e1
                ? 'LGBM'
                : null,
          canhBao: e2 ? (canhBaoRows(e2, ref).find((r) => r.maSKU === params.maSKU) ?? null) : null,
          canhBaoMeta: e2 ? await metaOf(e2) : null,
          deXuatNhap: e4
            ? (deXuatNhapRows(e4, ref, withCost).find((r) => r.maSKU === params.maSKU) ?? null)
            : null,
          deXuatNhapMeta: e4 ? await metaOf(e4) : null,
          deXuatGiamGia: e3
            ? deXuatGiamGiaRows(e3, ref, withCost).filter((r) => r.maSKU === params.maSKU)
            : [],
        },
      })
    },
  ),
]
