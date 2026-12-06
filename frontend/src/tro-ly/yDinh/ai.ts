/**
 * Câu hỏi về AI của Trợ lý RSMart (đợt C2): đề xuất nhập hàng, đề xuất giảm giá, cảnh báo tồn kho, dự báo, hiệu quả
 * khuyến mại, tình trạng chạy AI. Chỉ đọc envelope qua /api/v1/ai/* (AI chỉ đề xuất — duyệt ở màn hình AI).
 * Mỗi câu trả lời ghi thời điểm AI chạy, dữ liệu tới ngày, nhãn "Dữ liệu mô phỏng" và cảnh báo kết quả cũ (CLAUDE.md §10).
 */
import type { AiCheDoModule, AiDeXuatNhap, AiEnvelopeMeta, AiModuleDeXuat } from '../../api/types.ts'
import type { BrandTone } from '../../components/BrandTag.tsx'
import { formatInstant, formatLocalDate } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { formatQuantity } from '../../domain/uom.ts'
import {
  KET_QUA_KM,
  LOAI_GIAM_GIA,
  MUC_CANH_BAO,
  NHAN_LICH_SU,
  PHUONG_PHAP_TEN,
  UU_TIEN_NHAP,
  loaiGiamGia,
} from '../../pages/ai/aiLabels.ts'
import type { Khoi, NguCanh, Tone, TraLoi, YDinh } from '../types.ts'
import { khongMotMon, timSanPham } from './hangHoa.ts'

const TONE: Record<BrandTone, Tone> = { green: 'tot', orange: 'canh-bao', red: 'loi', neutral: 'trung-tinh' }
const so = (n: number, max = 1) => n.toLocaleString('vi-VN', { maximumFractionDigits: max })
const phanTram = (p: number) => `${so(p * 100, 0)}%`
const TEN_MODULE: Record<AiModuleDeXuat, string> = {
  'AI-02': 'Cảnh báo tồn kho',
  'AI-03': 'Đề xuất giảm giá',
  'AI-04': 'Đề xuất nhập hàng',
}

/** Dòng nguồn của kết quả AI: lúc chạy, dữ liệu tới ngày, mô phỏng, cũ. */
function nguonAi(meta: AiEnvelopeMeta): Khoi[] {
  const out: Khoi[] = []
  if (meta.isSynthetic) out.push({ loai: 'nhan', noiDung: 'Dữ liệu mô phỏng', tone: 'canh-bao' })
  if (meta.stale)
    out.push({
      loai: 'luu-y',
      tone: 'canh-bao',
      noiDung: `Kết quả AI đã cũ hơn ${meta.soGioCanhBao} giờ — AI có thể chưa chạy lại. Xem AI › Vận hành AI.`,
    })
  out.push({
    loai: 'van-ban',
    noiDung: `AI chạy lúc ${formatInstant(meta.generatedAt)} · dữ liệu tới ${meta.dataAsOf ? formatLocalDate(meta.dataAsOf) : '—'}. AI chỉ đề xuất — người quản lý duyệt.`,
  })
  return out
}

/** Module đang chạy ngầm và người hỏi không phải người duyệt → máy chủ trả rỗng. */
function chayNgam(ctx: NguCanh, moduleId: AiModuleDeXuat, cheDo: AiCheDoModule | undefined): Khoi | null {
  if (cheDo?.cheDo !== 'NGAM') return null
  return ctx.can('AI_DUYET')
    ? {
        loai: 'luu-y',
        noiDung: `**${TEN_MODULE[moduleId]}** đang **chạy ngầm** — chỉ người duyệt AI thấy để so với thực tế; bật cho nhân viên ở AI › Vận hành AI.`,
      }
    : {
        loai: 'luu-y',
        noiDung: `**${TEN_MODULE[moduleId]}** đang **chạy ngầm** (quản lý chưa bật cho nhân viên xem) nên mình chưa có đề xuất để báo bạn.`,
      }
}

/** Cảnh báo đầu tiên của envelope (vd. dữ liệu bán cũ hơn 2 ngày → không đề xuất — luật F-04). */
const canhBaoDau = (meta: AiEnvelopeMeta): Khoi[] =>
  meta.warnings[0] ? [{ loai: 'luu-y', noiDung: meta.warnings[0] }] : []

// ---------------------------------------------------------------- AI-04 đề xuất nhập hàng
const qtyNhap = (r: AiDeXuatNhap) =>
  `${formatQuantity(r.recommendedOrderQty)} ${r.donVi?.tenDonVi ?? ''}`.trim()

const nhapHang: YDinh = {
  id: 'ai-nhap-hang',
  nhom: 'ai',
  tieuDe: 'Nên nhập hàng gì?',
  cauMau: [
    'nên nhập hàng gì',
    'đề xuất nhập hàng hôm nay',
    'cần đặt thêm hàng gì',
    'ai gợi ý nhập bao nhiêu',
    'tuần này nên nhập gì',
  ],
  khaiNiemChinh: ['DE_XUAT', 'NHAP_HANG', 'DAT_HANG_NHAP'],
  quyen: ['AI_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.aiDeXuatNhap()
    const meta = r.meta.envelope
    const ds = r.data.flatMap((g) => g.records).sort((a, b) => a.priorityRank - b.priorityRank)
    const lien: Khoi = {
      loai: 'lien-ket',
      muc: [{ nhan: 'Đề xuất nhập hàng', duongDan: '/ai/de-xuat-nhap-hang' }],
    }
    if (!ds.length) {
      const ngam = chayNgam(ctx, 'AI-04', r.meta.cheDo)
      return {
        khoi: [
          ...(ngam
            ? [ngam]
            : [{ loai: 'van-ban', noiDung: 'AI **chưa có đề xuất nhập hàng** nào đang chờ duyệt.' } as Khoi]),
          ...(ngam ? [] : canhBaoDau(meta)),
          ...nguonAi(meta),
          lien,
        ],
      }
    }
    const tongTien = r.data.reduce((s, g) => s + (g.tongTien ?? 0), 0)
    const coTien = r.data.some((g) => g.tongTien !== undefined)
    const dau = ds[0] as AiDeXuatNhap
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `AI đề xuất nhập **${ds.length}** mặt hàng từ **${r.data.length}** nhà cung cấp${coTien ? `, dự kiến **${formatVnd(tongTien)}**` : ''}. Gấp nhất:`,
        },
        {
          loai: 'bang',
          cot: [{ ten: 'Mặt hàng' }, { ten: 'Nhập', phai: true }, { ten: 'Mức' }],
          dong: ds
            .slice(0, 8)
            .map((x) => [x.tenSanPham, qtyNhap(x), UU_TIEN_NHAP[x.priority]?.label ?? x.priority]),
          ghiChu: ds.length > 8 ? `… và ${ds.length - 8} mặt hàng khác.` : undefined,
        },
        { loai: 'van-ban', noiDung: `Lý do (${dau.tenSanPham}): ${dau.reason}` },
        ...(chayNgam(ctx, 'AI-04', r.meta.cheDo) ? [chayNgam(ctx, 'AI-04', r.meta.cheDo) as Khoi] : []),
        ...nguonAi(meta),
        lien,
      ],
      goiY: ['Duyệt đề xuất AI thế nào?', 'Món nào có nguy cơ hết hàng?'],
    }
  },
}

// ---------------------------------------------------------------- AI-03 đề xuất giảm giá
const giamGia: YDinh = {
  id: 'ai-giam-gia',
  nhom: 'ai',
  tieuDe: 'Nên giảm giá lô nào?',
  cauMau: [
    'nên giảm giá lô nào',
    'đề xuất giảm giá',
    'lô nào nên xả hàng',
    'ai gợi ý giảm giá gì',
    'giảm bao nhiêu phần trăm thì bán hết',
  ],
  khaiNiemChinh: ['DE_XUAT', 'GIAM_GIA'],
  quyen: ['AI_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.aiDeXuatGiamGia()
    const meta = r.meta.envelope
    const ds = r.data.filter((d) => !d.phanHoi && Number(d.proposedDiscountPct) > 0)
    const lien: Khoi = {
      loai: 'lien-ket',
      muc: [{ nhan: 'Đề xuất giảm giá', duongDan: '/ai/de-xuat-giam-gia' }],
    }
    if (!ds.length) {
      const ngam = chayNgam(ctx, 'AI-03', r.meta.cheDo)
      return {
        khoi: [
          ...(ngam
            ? [ngam]
            : [{ loai: 'van-ban', noiDung: 'AI **chưa có đề xuất giảm giá** nào đang chờ duyệt.' } as Khoi]),
          ...(ngam ? [] : canhBaoDau(meta)),
          ...nguonAi(meta),
          lien,
        ],
      }
    }
    const dau = ds[0]
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `AI đề xuất giảm giá **${ds.length}** mục:` },
        {
          loai: 'bang',
          cot: [
            { ten: 'Mặt hàng' },
            { ten: 'Loại' },
            { ten: 'Giảm', phai: true },
            { ten: 'Giá sau giảm', phai: true },
          ],
          dong: ds
            .slice(0, 8)
            .map((d) => [
              d.tenSanPham,
              `${LOAI_GIAM_GIA[loaiGiamGia(d)]?.label ?? d.recordType}${d.hanSuDung ? ` · HSD ${formatLocalDate(d.hanSuDung)}` : ''}`,
              `${so(Number(d.proposedDiscountPct))}%`,
              formatVnd(d.discountedPrice),
            ]),
          ghiChu: ds.length > 8 ? `… và ${ds.length - 8} mục khác.` : undefined,
        },
        ...(dau ? [{ loai: 'van-ban', noiDung: `Lý do (${dau.tenSanPham}): ${dau.reason}` } as Khoi] : []),
        {
          loai: 'luu-y',
          noiDung: 'Giá sau giảm luôn giữ biên lãi tối thiểu và không vượt trần giảm của cửa hàng.',
        },
        ...nguonAi(meta),
        lien,
      ],
      goiY: ['Duyệt đề xuất AI thế nào?', 'Lô nào sắp hết hạn?'],
    }
  },
}

// ---------------------------------------------------------------- AI-02 cảnh báo tồn kho
const canhBao: YDinh = {
  id: 'ai-canh-bao',
  nhom: 'ai',
  tieuDe: 'Món nào có nguy cơ hết hàng?',
  cauMau: [
    'cảnh báo tồn kho',
    'món nào có nguy cơ hết hàng',
    'ai cảnh báo gì',
    'hàng nào sắp cháy hàng theo dự báo',
    'rủi ro hết hàng',
  ],
  khaiNiemChinh: ['NGUY_CO', 'THONG_BAO', 'AI', 'DU_BAO'],
  quyen: ['AI_XEM'],
  traLoi: async (ctx) => {
    const [nguyCo, het] = await Promise.all([
      ctx.api.aiCanhBao({ mucDo: 'STOCKOUT_RISK', pageSize: 8 }),
      ctx.api.aiCanhBao({ mucDo: 'OUT_OF_STOCK', pageSize: 1 }),
    ])
    const meta = nguyCo.meta.envelope
    const th = nguyCo.meta.tongHop
    const lien: Khoi = {
      loai: 'lien-ket',
      muc: [{ nhan: 'Cảnh báo tồn kho', duongDan: '/ai/canh-bao-ton-kho' }],
    }
    const ngam = chayNgam(ctx, 'AI-02', nguyCo.meta.cheDo)
    if (ngam && !Object.keys(th).length) return { khoi: [ngam, ...nguonAi(meta), lien] }
    const khoi: Khoi[] = [
      {
        loai: 'thong-so',
        muc: (['OUT_OF_STOCK', 'STOCKOUT_RISK', 'LOW_STOCK'] as const).map((m) => ({
          nhan: MUC_CANH_BAO[m].label,
          giaTri: `${th[m] ?? 0} mặt hàng`,
          tone: (th[m] ?? 0) ? TONE[MUC_CANH_BAO[m].tone] : undefined,
        })),
      },
    ]
    if (nguyCo.data.length)
      khoi.push({
        loai: 'bang',
        cot: [
          { ten: 'Nguy cơ hết hàng' },
          { ten: 'Đủ bán', phai: true },
          { ten: 'Khả năng hết', phai: true },
        ],
        dong: nguyCo.data.map((c) => [
          c.tenSanPham,
          c.runwayDays !== null ? `~${so(c.runwayDays)} ngày` : '—',
          c.stockoutProbability !== null ? phanTram(c.stockoutProbability) : '—',
        ]),
        ghiChu: `"Khả năng hết" = xác suất hết hàng trước khi kịp nhập (theo dự báo AI).${het.meta.total ? ` ${het.meta.total} mặt hàng đã hết — hỏi "hàng nào đang hết?".` : ''}`,
      })
    else
      khoi.push({ loai: 'van-ban', noiDung: 'Không có mặt hàng nào có nguy cơ hết hàng trước khi kịp nhập.' })
    if (!Object.keys(th).length) khoi.push(...canhBaoDau(meta))
    if (ngam) khoi.push(ngam)
    khoi.push(...nguonAi(meta), lien)
    return { khoi, goiY: ['Nên nhập hàng gì?', 'Hàng nào đang hết?'] }
  },
}

// ---------------------------------------------------------------- AI-01 dự báo
const duBao: YDinh = {
  id: 'ai-du-bao-sp',
  nhom: 'ai',
  tieuDe: 'Dự báo bán 7 ngày tới?',
  cauMau: [
    'dự báo {sp} tuần tới',
    'tuần sau bán được bao nhiêu {sp}',
    '{sp} dự báo bán bao nhiêu',
    'ngày mai bán bao nhiêu {sp}',
    'dự báo bán 7 ngày tới',
    'dự báo nhu cầu tuần tới',
  ],
  khaiNiemChinh: ['DU_BAO'],
  quyen: ['AI_XEM'],
  coTenHang: true,
  traLoi: async (ctx) => {
    const kq = ctx.can('HANG_HOA_XEM') ? await timSanPham(ctx) : ({ loai: 'thieu-ten' } as const)
    if (kq.loai !== 'mot' && kq.loai !== 'thieu-ten') return khongMotMon(kq, (t) => `dự báo ${t}`, 'dự báo')
    const r = await ctx.api.aiDuBao(kq.loai === 'mot' ? kq.sp.maSKU : undefined)
    const ten = PHUONG_PHAP_TEN[r.phuongPhap as keyof typeof PHUONG_PHAP_TEN] ?? r.phuongPhapTen
    const ghiChu = `Phương pháp: ${ten} · lịch sử: ${NHAN_LICH_SU[r.nguonLichSu]}.`
    const lien: Khoi = { loai: 'lien-ket', muc: [{ nhan: 'Dự báo nhu cầu', duongDan: '/ai/du-bao' }] }
    if (kq.loai === 'mot') {
      const sku = r.sku
      if (!sku?.duBao.length)
        return {
          khoi: [
            {
              loai: 'van-ban',
              noiDung: `Chưa có dự báo cho **${kq.sp.tenSanPham}** (mặt hàng mới hoặc chưa đủ lịch sử bán).`,
            },
            ...nguonAi(r.meta),
            lien,
          ],
          sanPham: { maSKU: kq.sp.maSKU, tenSanPham: kq.sp.tenSanPham },
        }
      const bay = sku.duBao.slice(0, 7)
      const dv = sku.donVi?.tenDonVi ?? ''
      const tong = bay.reduce((s, d) => s + d.expectedUnits, 0)
      const daBan = sku.lichSu.slice(-7).reduce((s, d) => s + d.soLuong, 0)
      return {
        khoi: [
          {
            loai: 'van-ban',
            noiDung: `**${sku.tenSanPham}** — dự kiến bán **${so(tong)} ${dv}** trong ${bay.length} ngày tới (7 ngày qua: ${so(daBan)} ${dv}).`,
          },
          {
            loai: 'bang',
            cot: [{ ten: 'Ngày' }, { ten: 'Dự báo', phai: true }, { ten: 'Mức cao (P90)', phai: true }],
            dong: bay.map((d) => [
              formatLocalDate(d.ngay),
              so(d.expectedUnits),
              d.p90 !== null ? so(d.p90) : '—',
            ]),
            ghiChu: `Mức cao: 90% khả năng bán không vượt số này. ${ghiChu}`,
          },
          ...nguonAi(r.meta),
          lien,
        ],
        sanPham: { maSKU: sku.maSKU, tenSanPham: sku.tenSanPham },
      }
    }
    const nhom = [...r.nhom].sort((a, b) => b.doanhThu7Ngay - a.doanhThu7Ngay)
    const tong = nhom.reduce((s, n) => s + n.doanhThu7Ngay, 0)
    const thieu = nhom.reduce((s, n) => s + n.soMatHangCoTheThieu, 0)
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `7 ngày tới dự kiến bán khoảng **${formatVnd(tong)}** (theo giá bán hiện tại)${thieu ? `; **${thieu}** mặt hàng có thể thiếu hàng` : ''}. Theo nhóm:`,
        },
        {
          loai: 'bang',
          cot: [
            { ten: 'Nhóm hàng' },
            { ten: 'Doanh thu 7 ngày tới', phai: true },
            { ten: 'So 7 ngày qua', phai: true },
          ],
          dong: nhom
            .slice(0, 8)
            .map((n) => [
              n.tenDanhMuc,
              formatVnd(n.doanhThu7Ngay),
              n.thayDoiPct === null ? '—' : `${n.thayDoiPct >= 0 ? '+' : ''}${so(n.thayDoiPct)}%`,
            ]),
          ghiChu: `${ghiChu} Hỏi "dự báo <tên hàng>" để xem từng mặt hàng.`,
        },
        ...nguonAi(r.meta),
        lien,
      ],
      goiY: ['Món nào có nguy cơ hết hàng?', 'Nên nhập hàng gì?'],
    }
  },
}

// ---------------------------------------------------------------- AI-05 hiệu quả khuyến mại
const hieuQuaKm: YDinh = {
  id: 'ai-hieu-qua-km',
  nhom: 'ai',
  tieuDe: 'Khuyến mại vừa rồi có lãi không?',
  cauMau: [
    'khuyến mãi vừa rồi có lãi không',
    'hiệu quả khuyến mại',
    'chương trình giảm giá có hiệu quả không',
    'km nào lời nhất',
  ],
  khaiNiemChinh: ['KHUYEN_MAI', 'LOI_NHUAN'],
  quyen: ['AI_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.aiHieuQuaKm()
    const meta = r.meta.envelope
    const ds = r.data.filter((d) => d.coTrongCuaHang).sort((a, b) => b.endDate.localeCompare(a.endDate))
    const lien: Khoi = {
      loai: 'lien-ket',
      muc: [{ nhan: 'Hiệu quả khuyến mại', duongDan: '/ai/hieu-qua-khuyen-mai' }],
    }
    if (!ds.length)
      return {
        khoi: [
          { loai: 'van-ban', noiDung: 'AI chưa đánh giá chương trình khuyến mại nào của cửa hàng.' },
          ...canhBaoDau(meta),
          ...nguonAi(meta),
          lien,
        ],
      }
    const lai = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${formatVnd(Math.round(v))}`)
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `AI đã đánh giá **${ds.length}** chương trình (mới nhất trước):` },
        {
          loai: 'bang',
          cot: [{ ten: 'Khuyến mại' }, { ten: 'Kết quả' }, { ten: 'Lãi ròng tăng thêm', phai: true }],
          dong: ds
            .slice(0, 6)
            .map((d) => [
              `${d.promotionName} (${formatLocalDate(d.startDate).slice(0, 5)}–${formatLocalDate(d.endDate).slice(0, 5)})`,
              KET_QUA_KM[d.outcomeStatus]?.label ?? d.outcomeStatus,
              lai(d.netIncrementalGrossProfit ?? d.incrementalGrossProfit),
            ]),
          ghiChu:
            'Lãi ròng tăng thêm = lãi tăng so với khi không chạy khuyến mại − hàng khác bị bán chậm lại − khách mua dồn sớm − hàng tặng. "Chưa kết luận được" khi khoảng tin cậy 95% còn chứa 0.',
        },
        ...nguonAi(meta),
        lien,
      ],
      goiY: ['Đang có khuyến mại gì?', 'Tạo khuyến mại thế nào?'],
    }
  },
}

// ---------------------------------------------------------------- vận hành AI
const vanHanh: YDinh = {
  id: 'ai-van-hanh',
  nhom: 'ai',
  tieuDe: 'AI chạy lần cuối lúc nào?',
  cauMau: ['ai chạy lần cuối lúc nào', 'ai có lỗi không', 'kết quả ai mới chưa', 'ai cập nhật chưa'],
  khaiNiemChinh: ['AI'],
  quyen: ['AI_XEM'],
  traLoi: async (ctx) => {
    const [vh, tq] = await Promise.all([ctx.api.aiVanHanh(), ctx.api.aiTongQuan()])
    const kq = vh.ketQuaChayCuoi
    const loi = kq ? Object.entries(kq.modules).filter(([, m]) => !m.ok) : []
    const cu = tq.modules.filter((m) => m.meta?.stale)
    const muc: Array<{ nhan: string; giaTri: string; tone?: Tone }> = [
      {
        nhan: 'Lần chạy cuối',
        giaTri: kq?.finishedAt ? formatInstant(kq.finishedAt) : 'chưa chạy',
        tone: kq ? (kq.ok ? 'tot' : 'loi') : 'canh-bao',
      },
      {
        nhan: 'Kết quả',
        giaTri: !kq ? '—' : kq.ok ? 'Thành công' : `Lỗi ở ${loi.map(([m]) => m).join(', ') || 'một module'}`,
      },
    ]
    if (vh.luotChay?.dangChay) muc.push({ nhan: 'Đang chạy', giaTri: 'AI đang chạy…', tone: 'canh-bao' })
    if (vh.luotChay?.lanChayTiepTheo)
      muc.push({ nhan: 'Lần chạy tới', giaTri: formatInstant(vh.luotChay.lanChayTiepTheo) })
    muc.push({
      nhan: 'Hiện cho nhân viên',
      giaTri: (Object.keys(vh.cheDo) as AiModuleDeXuat[])
        .map((m) => `${TEN_MODULE[m]}: ${vh.cheDo[m].cheDo === 'HIEN' ? 'hiện' : 'chạy ngầm'}`)
        .join(' · '),
    })
    const khoi: Khoi[] = [{ loai: 'thong-so', muc }]
    if (cu.length)
      khoi.push({
        loai: 'luu-y',
        tone: 'canh-bao',
        noiDung: `Kết quả cũ (quá ${cu[0]?.meta?.soGioCanhBao ?? 36} giờ): ${cu.map((m) => m.moduleName).join(', ')}.`,
      })
    for (const c of tq.canhBaoVanHanh.slice(0, 3))
      khoi.push({
        loai: 'luu-y',
        tone: c.mucDo === 'THONG_TIN' ? 'trung-tinh' : 'canh-bao',
        noiDung: c.noiDung,
      })
    khoi.push({ loai: 'lien-ket', muc: [{ nhan: 'Vận hành AI', duongDan: '/ai/van-hanh' }] })
    const tl: TraLoi = { khoi, goiY: ['AI chạy ngầm nghĩa là gì?'] }
    return tl
  },
}

export const Y_DINH_AI: YDinh[] = [nhapHang, giamGia, canhBao, duBao, hieuQuaKm, vanHanh]
