/**
 * Câu hỏi số liệu kinh doanh của Trợ lý RSMart (đợt C2): doanh thu, lợi nhuận, hàng bán chạy / bán chậm, công nợ nhà
 * cung cấp, sổ quỹ, ca đang mở, đơn đặt đến hẹn / quá hẹn, khách hỏi mà hết hàng.
 * Số liệu lấy từ đúng API báo cáo mà màn hình dùng, bằng phiên của người hỏi — máy chủ tự ẩn lãi gộp / giá vốn khi thiếu
 * quyền. Số mô phỏng (chưa có hóa đơn) luôn gắn nhãn "Dữ liệu mô phỏng" (CLAUDE.md §0.8).
 */
import { PHUONG_THUC_LABEL } from '../../app/labels.ts'
import type { BaoCaoBanHangDong, PhuongThucThanhToan } from '../../api/types.ts'
import { businessDate, formatInstant, formatLocalDate } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { docKhoangNgay, type KhoangNgay, kyTruoc, noiTuongLai } from '../thoiGian.ts'
import type { Khoi, NguCanh, Tone, TraLoi, YDinh } from '../types.ts'

const SO_DONG = 10

/** "▲ 12,5% so với …" — null khi không so được. */
function soSanh(nay: number, truoc: number, nhanTruoc: string): { giaTri: string; tone: Tone } | null {
  if (!truoc) return null
  const pct = ((nay - truoc) / Math.abs(truoc)) * 100
  const s = `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}% so với ${nhanTruoc}`
  return { giaTri: s, tone: pct >= 0 ? 'tot' : 'canh-bao' }
}

const bienLai = (lai: number, thuan: number) =>
  thuan ? `${((lai / thuan) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—'

const nhanMoPhong = (co: boolean): Khoi[] =>
  co
    ? [
        { loai: 'nhan', noiDung: 'Gồm dữ liệu mô phỏng', tone: 'canh-bao' },
        {
          loai: 'luu-y',
          tone: 'canh-bao',
          noiDung:
            'Ngày chưa có hóa đơn thật trên hệ thống dùng **số mô phỏng** (dữ liệu huấn luyện AI) — chỉ để minh họa, không phải doanh thu thật.',
        },
      ]
    : []

type TongKy = Omit<BaoCaoBanHangDong, 'ky' | 'tuNgay' | 'denNgay'>

async function tongKy(ctx: NguCanh, k: KhoangNgay): Promise<TongKy> {
  return (await ctx.api.baoCaoBanHang({ tuNgay: k.tuNgay, denNgay: k.denNgay })).tongHop
}

function tuongLai(ctx: NguCanh): TraLoi | null {
  if (!noiTuongLai(ctx.pt.tu)) return null
  return {
    khoi: [
      {
        loai: 'van-ban',
        noiDung:
          'Số liệu bán hàng chỉ có cho ngày đã qua. Muốn biết sắp tới bán được bao nhiêu, xem **dự báo** của AI:',
      },
      { loai: 'lien-ket', muc: [{ nhan: 'Dự báo nhu cầu', duongDan: '/ai/du-bao' }] },
    ],
    goiY: ['Dự báo bán 7 ngày tới?'],
  }
}

// ---------------------------------------------------------------- doanh thu
const doanhThu: YDinh = {
  id: 'sl-doanh-thu',
  nhom: 'so-lieu',
  tieuDe: 'Doanh thu hôm nay bao nhiêu?',
  cauMau: [
    'doanh thu hôm nay bao nhiêu',
    'hôm qua bán được bao nhiêu',
    'doanh số tháng này',
    'tuần này thu được bao nhiêu tiền',
    'bán được bao nhiêu tiền rồi',
    'hôm nay bao nhiêu hóa đơn',
    'số đơn hôm nay',
    'so sánh doanh thu với tuần trước',
  ],
  khaiNiemChinh: ['DOANH_THU', 'HOA_DON', 'BAN_HANG'],
  quyen: ['BAO_CAO_XEM'],
  traLoi: async (ctx) => {
    const tl = tuongLai(ctx)
    if (tl) return tl
    const k = docKhoangNgay(ctx.pt.tu, ctx.homNay, 'hom-nay')
    const kt = kyTruoc(k)
    const motNgay = k.tuNgay === k.denNgay
    const [nay, truoc, cuoiNgay] = await Promise.all([
      tongKy(ctx, k),
      tongKy(ctx, kt),
      motNgay ? ctx.api.cuoiNgay(k.tuNgay) : Promise.resolve(null),
    ])
    const ss = soSanh(nay.doanhThuThuan, truoc.doanhThuThuan, k.tuNgay === ctx.homNay ? 'hôm qua' : kt.nhan)
    const muc: Array<{ nhan: string; giaTri: string; tone?: Tone }> = [
      { nhan: 'Doanh thu thuần', giaTri: `**${formatVnd(nay.doanhThuThuan)}**`, tone: 'tot' },
      { nhan: 'Doanh thu', giaTri: formatVnd(nay.doanhThu) },
      { nhan: 'Trả hàng', giaTri: formatVnd(nay.traHang) },
      {
        nhan: 'Số hóa đơn',
        giaTri:
          nay.soDon === null
            ? '— (chỉ có số mô phỏng)'
            : nay.coMoPhong
              ? `${nay.soDon} (chỉ đếm ngày có hóa đơn thật)`
              : String(nay.soDon),
      },
    ]
    if (nay.laiGop !== undefined)
      muc.push({
        nhan: 'Lãi gộp',
        giaTri: `${formatVnd(nay.laiGop)} (biên ${bienLai(nay.laiGop, nay.doanhThuThuan)})`,
      })
    if (ss) muc.push({ nhan: 'So sánh', ...ss })
    const khoi: Khoi[] = [
      { loai: 'van-ban', noiDung: `Doanh thu **${k.nhan}**:` },
      { loai: 'thong-so', muc },
    ]
    if (cuoiNgay && cuoiNgay.kpi.soDon > 0) {
      const pt = (Object.entries(cuoiNgay.theoPhuongThuc) as Array<[PhuongThucThanhToan, number]>).filter(
        ([, v]) => v,
      )
      if (pt.length)
        khoi.push({
          loai: 'bang',
          cot: [{ ten: 'Thanh toán' }, { ten: 'Số tiền', phai: true }],
          dong: pt.map(([p, v]) => [PHUONG_THUC_LABEL[p], formatVnd(v)]),
          ghiChu: cuoiNgay.soHoaDonHuy ? `${cuoiNgay.soHoaDonHuy} hóa đơn đã hủy (không tính).` : undefined,
        })
    }
    if (!nay.doanhThu && !nay.coMoPhong)
      khoi.push({ loai: 'luu-y', noiDung: `Chưa có hóa đơn nào ${k.nhan}.` })
    khoi.push(...nhanMoPhong(nay.coMoPhong || truoc.coMoPhong))
    khoi.push({
      loai: 'lien-ket',
      muc: motNgay
        ? [{ nhan: 'Báo cáo cuối ngày', duongDan: '/bao-cao/cuoi-ngay' }]
        : [{ nhan: 'Báo cáo bán hàng', duongDan: '/bao-cao/ban-hang' }],
    })
    return {
      khoi,
      goiY: [
        k.tuNgay === ctx.homNay ? 'Doanh thu hôm qua?' : 'Doanh thu hôm nay?',
        'Doanh thu tháng này?',
        'Hàng nào bán chạy nhất tuần này?',
        ...(ctx.can('BAO_CAO_LOI_NHUAN')
          ? [`Lợi nhuận ${k.coNoi ? k.nhan.replace(/ \(.*\)$/, '') : 'hôm nay'}?`]
          : []),
      ],
    }
  },
}

// ---------------------------------------------------------------- lợi nhuận
const loiNhuan: YDinh = {
  id: 'sl-loi-nhuan',
  nhom: 'so-lieu',
  tieuDe: 'Lợi nhuận hôm nay bao nhiêu?',
  cauMau: [
    'lợi nhuận hôm nay',
    'tháng này lãi bao nhiêu',
    'lãi gộp tuần này',
    'cửa hàng có lời không',
    'tiền lời hôm qua',
  ],
  khaiNiemChinh: ['LOI_NHUAN'],
  quyen: ['BAO_CAO_XEM', 'BAO_CAO_LOI_NHUAN'],
  traLoi: async (ctx) => {
    const tl = tuongLai(ctx)
    if (tl) return tl
    const k = docKhoangNgay(ctx.pt.tu, ctx.homNay, 'hom-nay')
    const kt = kyTruoc(k)
    const [nay, truoc, top] = await Promise.all([
      tongKy(ctx, k),
      tongKy(ctx, kt),
      ctx.api.baoCaoHangHoa({ tuNgay: k.tuNgay, denNgay: k.denNgay, orderBy: 'laiGop', pageSize: 5 }),
    ])
    if (nay.laiGop === undefined)
      return {
        khoi: [
          { loai: 'luu-y', tone: 'canh-bao', noiDung: 'Máy chủ không trả lãi gộp cho vai trò của bạn.' },
        ],
      }
    const ss =
      truoc.laiGop !== undefined
        ? soSanh(nay.laiGop, truoc.laiGop, k.tuNgay === ctx.homNay ? 'hôm qua' : kt.nhan)
        : null
    const khoi: Khoi[] = [
      { loai: 'van-ban', noiDung: `Lãi gộp **${k.nhan}** (doanh thu thuần − giá vốn hàng bán):` },
      {
        loai: 'thong-so',
        muc: [
          { nhan: 'Lãi gộp', giaTri: `**${formatVnd(nay.laiGop)}**`, tone: nay.laiGop >= 0 ? 'tot' : 'loi' },
          { nhan: 'Biên lãi gộp', giaTri: bienLai(nay.laiGop, nay.doanhThuThuan) },
          { nhan: 'Doanh thu thuần', giaTri: formatVnd(nay.doanhThuThuan) },
          ...(ss ? [{ nhan: 'So sánh', ...ss }] : []),
        ],
      },
    ]
    const dong = top.data.filter((d) => d.laiGop !== undefined)
    if (dong.length)
      khoi.push({
        loai: 'bang',
        cot: [{ ten: 'Lãi nhiều nhất' }, { ten: 'Lãi gộp', phai: true }, { ten: 'Biên', phai: true }],
        dong: dong.map((d) => [
          d.tenSanPham,
          formatVnd(d.laiGop ?? 0),
          d.bienLai ? `${d.bienLai.replace('.', ',')}%` : '—',
        ]),
      })
    khoi.push({
      loai: 'luu-y',
      noiDung: 'Lãi gộp chưa trừ chi phí khác (điện, mặt bằng, lương…) — các khoản đó ở Sổ quỹ.',
    })
    khoi.push(...nhanMoPhong(nay.coMoPhong || top.meta.tongHop.coMoPhong))
    khoi.push({ loai: 'lien-ket', muc: [{ nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' }] })
    return { khoi, goiY: ['Lợi nhuận tháng này?', 'Doanh thu hôm nay?'] }
  },
}

// ---------------------------------------------------------------- bán chạy / bán chậm
const banChay: YDinh = {
  id: 'sl-ban-chay',
  nhom: 'so-lieu',
  tieuDe: 'Hàng nào bán chạy nhất?',
  cauMau: [
    'hàng nào bán chạy nhất',
    'top 10 bán chạy',
    'món bán nhiều nhất tuần này',
    'mặt hàng doanh thu cao nhất',
    'bán chạy tháng này',
  ],
  khaiNiemChinh: ['BAN_CHAY'],
  quyen: ['BAO_CAO_XEM'],
  traLoi: async (ctx) => {
    const k = docKhoangNgay(ctx.pt.tu, ctx.homNay, '7-ngay')
    const theoSoLuong = /\bso luong\b/.test(ctx.pt.tu.join(' '))
    const r = await ctx.api.baoCaoHangHoa({
      tuNgay: k.tuNgay,
      denNgay: k.denNgay,
      orderBy: theoSoLuong ? 'soLuong' : 'doanhThu',
      pageSize: SO_DONG,
    })
    if (!r.data.length)
      return { khoi: [{ loai: 'van-ban', noiDung: `Chưa bán được mặt hàng nào ${k.nhan}.` }] }
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Top ${r.data.length} bán chạy **${k.nhan}** (theo ${theoSoLuong ? 'số lượng' : 'doanh thu'}), trong ${r.meta.tongHop.soLuongMatHang} mặt hàng có bán:`,
        },
        {
          loai: 'bang',
          cot: [
            { ten: '#' },
            { ten: 'Mặt hàng' },
            { ten: 'SL', phai: true },
            { ten: 'Doanh thu', phai: true },
          ],
          dong: r.data.map((d, i) => [
            String(i + 1),
            d.tenSanPham,
            `${formatQuantity(d.soLuong)} ${d.tenDonVi}`,
            formatVnd(d.doanhThu),
          ]),
        },
        ...nhanMoPhong(r.meta.tongHop.coMoPhong),
        { loai: 'lien-ket', muc: [{ nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' }] },
      ],
      goiY: ['Hàng nào bán chậm?', theoSoLuong ? 'Bán chạy theo doanh thu?' : 'Bán chạy theo số lượng?'],
    }
  },
}

const banCham: YDinh = {
  id: 'sl-ban-cham',
  nhom: 'so-lieu',
  tieuDe: 'Hàng nào bán chậm?',
  cauMau: [
    'hàng nào bán chậm',
    'hàng ế',
    'món nào không bán được',
    'mặt hàng bán ít nhất',
    'hàng tồn lâu không bán',
  ],
  khaiNiemChinh: ['BAN_CHAM'],
  quyen: ['BAO_CAO_XEM'],
  traLoi: async (ctx) => {
    const k = docKhoangNgay(ctx.pt.tu, ctx.homNay, '30-ngay')
    const p = { tuNgay: k.tuNgay, denNgay: k.denNgay, orderBy: 'soLuong' as const }
    const dau = await ctx.api.baoCaoHangHoa({ ...p, pageSize: 1 })
    const tong = dau.meta.total
    const cuoi = tong
      ? await ctx.api.baoCaoHangHoa({ ...p, pageSize: SO_DONG, currentItem: Math.max(0, tong - SO_DONG) })
      : null
    const dangBan = ctx.can('HANG_HOA_XEM')
      ? (await ctx.api.sanPhamList({ dangKinhDoanh: true, pageSize: 1 })).meta.total
      : null
    const khongBan = dangBan !== null ? Math.max(0, dangBan - tong) : null
    const khoi: Khoi[] = []
    if (khongBan !== null)
      khoi.push({
        loai: 'van-ban',
        noiDung: `**${k.nhan}**: khoảng **${khongBan}** mặt hàng đang kinh doanh **không bán được cái nào** (${tong}/${dangBan} mặt hàng có bán).`,
      })
    if (cuoi?.data.length)
      khoi.push(
        { loai: 'van-ban', noiDung: 'Bán ít nhất trong số hàng có bán:' },
        {
          loai: 'bang',
          cot: [{ ten: 'Mặt hàng' }, { ten: 'SL', phai: true }, { ten: 'Doanh thu', phai: true }],
          dong: [...cuoi.data]
            .reverse()
            .map((d) => [d.tenSanPham, `${formatQuantity(d.soLuong)} ${d.tenDonVi}`, formatVnd(d.doanhThu)]),
        },
      )
    khoi.push(...nhanMoPhong(dau.meta.tongHop.coMoPhong))
    const muc = [{ nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' }]
    if (ctx.can('AI_XEM'))
      muc.push({ nhan: 'Cảnh báo tồn kho (không bán 30 ngày)', duongDan: '/ai/canh-bao-ton-kho' })
    khoi.push({ loai: 'lien-ket', muc })
    return { khoi, goiY: ['Hàng nào bán chạy nhất?', ...(ctx.can('AI_XEM') ? ['Nên giảm giá lô nào?'] : [])] }
  },
}

// ---------------------------------------------------------------- công nợ nhà cung cấp
const congNoNcc: YDinh = {
  id: 'sl-cong-no-ncc',
  nhom: 'so-lieu',
  tieuDe: 'Đang nợ nhà cung cấp bao nhiêu?',
  cauMau: [
    'nợ nhà cung cấp bao nhiêu',
    'công nợ nhà cung cấp',
    'còn nợ đại lý nào',
    'tổng công nợ phải trả',
    'đang nợ ncc bao nhiêu tiền',
  ],
  khaiNiemChinh: ['CONG_NO', 'NCC'],
  quyen: ['NHA_CUNG_CAP_QUAN_LY'],
  traLoi: async (ctx) => {
    const r = await ctx.api.nhaCungCapList({ conNo: true, pageSize: 100 })
    const { tongCongNo, soConNo, coDuLieuMoPhong } = r.meta.tongHop
    if (!soConNo)
      return {
        khoi: [
          { loai: 'van-ban', noiDung: 'Cửa hàng **không nợ** nhà cung cấp nào.' },
          { loai: 'lien-ket', muc: [{ nhan: 'Nhà cung cấp', duongDan: '/doi-tac/nha-cung-cap' }] },
        ],
      }
    const ds = [...r.data].sort((a, b) => b.congNo - a.congNo)
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Đang nợ **${soConNo}** nhà cung cấp, tổng **${formatVnd(tongCongNo)}**:`,
        },
        {
          loai: 'bang',
          cot: [{ ten: 'Nhà cung cấp' }, { ten: 'Còn nợ', phai: true }, { ten: 'Nhập lần cuối' }],
          dong: ds
            .slice(0, 8)
            .map((n) => [
              n.tenNhaCungCap,
              formatVnd(n.congNo),
              n.lanNhapCuoi ? formatLocalDate(businessDate(n.lanNhapCuoi)) : '—',
            ]),
          ghiChu: ds.length > 8 ? `… và ${ds.length - 8} nhà cung cấp khác.` : undefined,
        },
        ...(coDuLieuMoPhong
          ? [{ loai: 'nhan', noiDung: 'Gồm dữ liệu mô phỏng', tone: 'canh-bao' } as Khoi]
          : []),
        { loai: 'lien-ket', muc: [{ nhan: 'Nhà cung cấp', duongDan: '/doi-tac/nha-cung-cap' }] },
      ],
      goiY: ['Trả nợ nhà cung cấp thế nào?'],
    }
  },
}

// ---------------------------------------------------------------- sổ quỹ
const soQuy: YDinh = {
  id: 'sl-so-quy',
  nhom: 'so-lieu',
  tieuDe: 'Quỹ tiền mặt còn bao nhiêu?',
  cauMau: [
    'tồn quỹ bao nhiêu',
    'tiền mặt trong quỹ còn bao nhiêu',
    'hôm nay chi bao nhiêu tiền',
    'tổng thu chi tháng này',
    'quỹ ngân hàng còn bao nhiêu',
  ],
  khaiNiemChinh: ['SO_QUY'],
  quyen: ['SO_QUY_XEM'],
  traLoi: async (ctx) => {
    const k = docKhoangNgay(ctx.pt.tu, ctx.homNay, 'hom-nay')
    const [tm, nh] = await Promise.all(
      (['TIEN_MAT', 'NGAN_HANG'] as const).map((loaiQuy) =>
        ctx.api.soQuy({
          loaiQuy,
          tuNgay: k.tuNgay,
          denNgay: k.denNgay,
          trangThai: 'HOAN_THANH',
          pageSize: 1,
        }),
      ),
    )
    const dong = (
      [
        ['Tiền mặt', tm],
        ['Ngân hàng', nh],
      ] as const
    ).map(([ten, r]) => {
      const t = r?.meta.tongHop
      return [
        ten,
        formatVnd(t?.quyDauKy ?? 0),
        formatVnd(t?.tongThu ?? 0),
        formatVnd(t?.tongChi ?? 0),
        `**${formatVnd(t?.tonCuoiKy ?? 0)}**`,
      ]
    })
    const conLai = (tm?.meta.tongHop.tonCuoiKy ?? 0) + (nh?.meta.tongHop.tonCuoiKy ?? 0)
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Sổ quỹ **${k.nhan}**${k.denNgay === ctx.homNay ? ` — hiện còn tổng **${formatVnd(conLai)}**` : ''}:`,
        },
        {
          loai: 'bang',
          cot: [
            { ten: 'Quỹ' },
            { ten: 'Đầu kỳ', phai: true },
            { ten: 'Thu', phai: true },
            { ten: 'Chi', phai: true },
            { ten: 'Cuối kỳ', phai: true },
          ],
          dong,
        },
        { loai: 'lien-ket', muc: [{ nhan: 'Sổ quỹ', duongDan: '/so-quy' }] },
      ],
      goiY: ['Ghi khoản thu, chi khác thế nào?', 'Tổng thu chi tháng này?'],
    }
  },
}

// ---------------------------------------------------------------- ca đang mở
const caHienTai: YDinh = {
  id: 'sl-ca',
  nhom: 'so-lieu',
  tieuDe: 'Ca hiện tại bán được bao nhiêu?',
  cauMau: [
    'ca hiện tại bán được bao nhiêu',
    'tiền trong két bao nhiêu',
    'ca này thu bao nhiêu tiền mặt',
    'ca của tôi bao nhiêu hóa đơn',
  ],
  khaiNiemChinh: ['CA', 'KET_CA'],
  quyen: ['KET_CA'],
  traLoi: async (ctx) => {
    const ca = await ctx.api.caHienTai()
    if (!ca)
      return {
        khoi: [
          {
            loai: 'van-ban',
            noiDung: 'Bạn **chưa mở ca** nào. Mở ca ở màn Bán hàng (nhập tiền đầu ca) rồi mới bán được.',
          },
          { loai: 'lien-ket', muc: [{ nhan: 'Bán hàng (POS)', duongDan: '/ban-hang' }] },
        ],
        goiY: ['Mở ca, kết ca thế nào?'],
      }
    const pt = (Object.entries(ca.theoPhuongThuc) as Array<[PhuongThucThanhToan, number]>).filter(
      ([, v]) => v,
    )
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Ca **${ca.maCa}** của ${ca.tenNguoiDung}, mở lúc ${formatInstant(ca.thoiDiemMo)}:`,
        },
        {
          loai: 'thong-so',
          muc: [
            { nhan: 'Số hóa đơn', giaTri: String(ca.soHoaDon) },
            { nhan: 'Khách trả', giaTri: `**${formatVnd(ca.doanhThu)}**`, tone: 'tot' },
            { nhan: 'Tiền mặt trong két (dự kiến)', giaTri: `**${formatVnd(ca.tienCuoiCaDuKien)}**` },
            {
              nhan: 'Gồm',
              giaTri: `đầu ca ${formatVnd(ca.tienDauCa)} + thu ${formatVnd(ca.tienMatThuTrongCa)} − chi ${formatVnd(ca.tienMatChiTrongCa)}`,
            },
            ...(ca.soPhieuTra
              ? [{ nhan: 'Trả hàng', giaTri: `${ca.soPhieuTra} phiếu, hoàn ${formatVnd(ca.tienHoan)}` }]
              : []),
          ],
        },
        ...(pt.length
          ? [
              {
                loai: 'bang',
                cot: [{ ten: 'Thanh toán' }, { ten: 'Số tiền', phai: true }],
                dong: pt.map(([p, v]) => [PHUONG_THUC_LABEL[p], formatVnd(v)]),
              } as Khoi,
            ]
          : []),
        { loai: 'lien-ket', muc: [{ nhan: 'Kết ca', duongDan: '/ban-hang/ket-ca' }] },
      ],
      goiY: ['Mở ca, kết ca thế nào?'],
    }
  },
}

// ---------------------------------------------------------------- đơn đặt của khách
const datHang: YDinh = {
  id: 'sl-dat-hang',
  nhom: 'so-lieu',
  tieuDe: 'Có đơn đặt nào đến hẹn, quá hẹn không?',
  cauMau: [
    'có đơn đặt nào quá hẹn không',
    'đơn đặt hôm nay',
    'khách nào hẹn lấy hàng hôm nay',
    'đơn đặt đang giữ hàng',
  ],
  khaiNiemChinh: ['QUA_HEN', 'DAT_HANG_KHACH'],
  quyen: ['BAN_HANG'],
  traLoi: async (ctx) => {
    const nv = await ctx.api.datHangNhacViec()
    const khoi: Khoi[] = [
      {
        loai: 'thong-so',
        muc: [
          { nhan: 'Đang giữ hàng', giaTri: `${nv.dangGiu} đơn` },
          {
            nhan: 'Hẹn lấy hôm nay',
            giaTri: `${nv.denHanHomNay} đơn`,
            tone: nv.denHanHomNay ? 'canh-bao' : undefined,
          },
          { nhan: 'Quá giờ hẹn', giaTri: `${nv.quaHen} đơn`, tone: nv.quaHen ? 'loi' : 'tot' },
        ],
      },
    ]
    if (nv.quaHen) {
      const ds = await ctx.api.datHangList({ quaHen: true, pageSize: 5 })
      khoi.push({
        loai: 'bang',
        cot: [{ ten: 'Đơn quá hẹn' }, { ten: 'Khách' }, { ten: 'Hẹn' }, { ten: 'Còn thu', phai: true }],
        dong: ds.data.map((d) => [
          d.maDatHang,
          d.tenKhachHang,
          d.ngayHenGiao ? formatInstant(d.ngayHenGiao) : '—',
          formatVnd(d.conLai),
        ]),
        ghiChu: 'Quá hẹn chỉ nhắc — hàng vẫn giữ tới khi lấy hoặc hủy đơn.',
      })
    } else if (!nv.dangGiu) khoi.unshift({ loai: 'van-ban', noiDung: 'Không có đơn đặt nào đang giữ hàng.' })
    khoi.push({ loai: 'lien-ket', muc: [{ nhan: 'Đặt hàng (khách)', duongDan: '/giao-dich/dat-hang' }] })
    return { khoi, goiY: ['Khách đặt hàng, giữ hàng thế nào?'] }
  },
}

// ---------------------------------------------------------------- khách hỏi mà hết hàng
const khachHoi: YDinh = {
  id: 'sl-khach-hoi',
  nhom: 'so-lieu',
  tieuDe: 'Hôm nay khách hỏi những hàng gì mà hết?',
  cauMau: [
    'hôm nay khách hỏi hàng gì hết',
    'món nào khách hỏi nhiều mà không có',
    'thống kê khách hỏi hết hàng',
    'tuần này khách hỏi những món nào',
    'báo cáo khách hỏi mà hết hàng',
  ],
  khaiNiemChinh: ['KHACH_HOI'],
  quyen: ['BAO_CAO_XEM'],
  traLoi: async (ctx) => {
    const k = docKhoangNgay(ctx.pt.tu, ctx.homNay, 'hom-nay')
    const r = await ctx.api.khachHoi({ tuNgay: k.tuNgay, denNgay: k.denNgay })
    const khoi: Khoi[] = [
      { loai: 'van-ban', noiDung: `**${k.nhan}**: khách hỏi mà hết hàng **${r.tongLan}** lần.` },
    ]
    if (r.theoMatHang.length)
      khoi.push({
        loai: 'bang',
        cot: [{ ten: 'Mặt hàng' }, { ten: 'Lần hỏi', phai: true }, { ten: 'Có thể bán giờ', phai: true }],
        dong: r.theoMatHang
          .slice(0, 8)
          .map((m) => [m.tenSanPham, String(m.soLan), `${formatQuantity(m.soLuongCoTheBan)} ${m.tenDonVi}`]),
      })
    if (r.hangChuaKinhDoanh.length)
      khoi.push({
        loai: 'bang',
        cot: [{ ten: 'Hàng cửa hàng chưa bán' }, { ten: 'Lần hỏi', phai: true }],
        dong: r.hangChuaKinhDoanh.slice(0, 5).map((m) => [m.moTa, String(m.soLan)]),
      })
    khoi.push({
      loai: 'lien-ket',
      muc: [{ nhan: 'Báo cáo khách hỏi hết hàng', duongDan: '/bao-cao/khach-hoi-het-hang' }],
    })
    return { khoi, goiY: ['Tuần này khách hỏi những món nào?', 'Hàng nào đang hết?'] }
  },
}

export const Y_DINH_SO_LIEU: YDinh[] = [
  doanhThu,
  loiNhuan,
  banChay,
  banCham,
  congNoNcc,
  soQuy,
  caHienTai,
  datHang,
  khachHoi,
]
