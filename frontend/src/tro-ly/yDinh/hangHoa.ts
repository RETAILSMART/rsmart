/**
 * Ý định tra cứu hàng hóa của Trợ lý RSMart: giá, tồn, lô / hạn sử dụng, giá vốn, thông tin, khuyến mại của một mặt
 * hàng; danh sách hàng hết / dưới định mức / sắp hết hạn / đã hết hạn; số mặt hàng và giá trị tồn.
 * Dữ liệu lấy qua API GET bằng phiên của người hỏi — giá vốn chỉ có khi máy chủ trả (quyền GIA_VON_XEM).
 */
import type { DanhMuc, KhuyenMai, SanPhamListItem } from '../../api/types.ts'
import { businessDate, diffDays, formatLocalDate } from '../../domain/date.ts'
import { formatVnd } from '../../domain/money.ts'
import { inPromotionScope } from '../../domain/promotion.ts'
import { formatQuantity } from '../../domain/uom.ts'
import { fold, fuzzyEq } from '../nlu/normalize.ts'
import type { Khoi, NguCanh, SanPhamNho, TraLoi, YDinh } from '../types.ts'

const SO_DONG = 8

const nho = (sp: Pick<SanPhamListItem, 'maSKU' | 'tenSanPham'>): SanPhamNho => ({
  maSKU: sp.maSKU,
  tenSanPham: sp.tenSanPham,
})

const isZero = (q: string) => Number(q) <= 0

const qty = (q: string, donVi: string) => `${formatQuantity(q)} ${donVi}`

export type KetQuaTim =
  | { loai: 'mot'; sp: SanPhamListItem }
  | { loai: 'nhieu'; ds: SanPhamListItem[]; tong: number; ten: string }
  | { loai: 'khong'; ten: string; ganDung: SanPhamListItem[] }
  | { loai: 'thieu-ten' }

/** Mức giống của tên hàng với câu hỏi: tỷ lệ từ trong câu hỏi có trong tên (gần đúng). */
function doGiong(ten: string, tu: string[]): number {
  const ws = fold(ten).split(' ')
  if (!tu.length) return 0
  return tu.filter((t) => ws.some((w) => w.startsWith(t) || fuzzyEq(w, t))).length / tu.length
}

/** Tìm mặt hàng theo tên trong câu hỏi (hoặc mặt hàng vừa nói tới). */
export async function timSanPham(ctx: NguCanh): Promise<KetQuaTim> {
  const ten = ctx.tenHang.trim()
  if (!ten) {
    const truoc = ctx.triNho.sanPhamTruoc
    if (!truoc) return { loai: 'thieu-ten' }
    const r = await ctx.api.sanPhamList({ q: truoc.maSKU, pageSize: 1 })
    const sp = r.data.find((s) => s.maSKU === truoc.maSKU)
    return sp ? { loai: 'mot', sp } : { loai: 'thieu-ten' }
  }
  const r = await ctx.api.sanPhamList({ q: ten, pageSize: SO_DONG })
  if (r.meta.total === 1 && r.data[0]) return { loai: 'mot', sp: r.data[0] }
  if (r.meta.total > 1) {
    const f = fold(ten)
    const dung = r.data.filter((s) => fold(s.tenSanPham) === f || s.maSKU.toLowerCase() === f)
    if (dung.length === 1 && dung[0]) return { loai: 'mot', sp: dung[0] }
    return { loai: 'nhieu', ds: r.data, tong: r.meta.total, ten }
  }
  // Không khớp đủ mọi từ → thử từng từ (dài trước), xếp theo độ giống — gợi ý "có phải…"
  const tu = fold(ten)
    .split(' ')
    .filter((t) => t.length >= 2)
  const thay = new Map<string, SanPhamListItem>()
  for (const t of [...tu].sort((a, b) => b.length - a.length).slice(0, 3)) {
    const rr = await ctx.api.sanPhamList({ q: t, pageSize: 20 })
    for (const s of rr.data) thay.set(s.maSKU, s)
  }
  const ganDung = [...thay.values()]
    .map((s) => ({ s, d: doGiong(s.tenSanPham, tu) }))
    .filter((x) => x.d >= 0.5)
    .sort((a, b) => b.d - a.d || a.s.tenSanPham.length - b.s.tenSanPham.length)
    .slice(0, 3)
    .map((x) => x.s)
  return { loai: 'khong', ten, ganDung }
}

/** Câu trả lời chung khi không xác định được đúng một mặt hàng. */
export function khongMotMon(
  kq: Exclude<KetQuaTim, { loai: 'mot' }>,
  mau: (ten: string) => string,
  hoi: string,
): TraLoi {
  if (kq.loai === 'thieu-ten')
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `Bạn muốn hỏi ${hoi} của mặt hàng nào? Ví dụ: "${mau('sữa tươi')}".` },
      ],
    }
  if (kq.loai === 'khong')
    return kq.ganDung.length
      ? {
          khoi: [{ loai: 'van-ban', noiDung: `Không thấy mặt hàng nào tên "${kq.ten}". Có phải bạn hỏi:` }],
          goiY: kq.ganDung.map((s) => mau(s.tenSanPham)),
        }
      : {
          khoi: [
            {
              loai: 'van-ban',
              noiDung: `Không thấy mặt hàng nào tên "${kq.ten}". Thử gõ tên khác, mã hàng, hoặc chữ cái đầu (ví dụ "sttt" = Sữa tươi tiệt trùng).`,
            },
          ],
        }
  return {
    khoi: [
      {
        loai: 'van-ban',
        noiDung: `Có ${kq.tong} mặt hàng khớp "${kq.ten}"${kq.tong > kq.ds.length ? ` (hiện ${kq.ds.length})` : ''}. Bạn chọn một món:`,
      },
    ],
    goiY: kq.ds.slice(0, 5).map((s) => mau(s.tenSanPham)),
    tenHangHoi: kq.ten,
  }
}

const linkSanPham = (sp: Pick<SanPhamListItem, 'maSKU'>): Khoi => ({
  loai: 'lien-ket',
  muc: [{ nhan: 'Mở trang mặt hàng', duongDan: `/hang-hoa/${encodeURIComponent(sp.maSKU)}` }],
})

const nhanMoPhong = (sp: Pick<SanPhamListItem, 'loaiDuLieu'>): Khoi[] =>
  sp.loaiDuLieu.startsWith('MO_PHONG')
    ? [{ loai: 'nhan', noiDung: 'Dữ liệu mô phỏng', tone: 'canh-bao' }]
    : []

/** Khuyến mại đang chạy áp cho mặt hàng (chỉ khi có quyền bán hàng — API /khuyen-mai/dang-ap-dung). */
async function kmCuaSanPham(ctx: NguCanh, sp: SanPhamListItem): Promise<KhuyenMai[]> {
  if (!ctx.can('BAN_HANG')) return []
  const [kms, dms] = await Promise.all([
    ctx.api.khuyenMaiDangApDung(),
    ctx.can('HANG_HOA_XEM') ? ctx.api.danhMuc() : Promise.resolve([] as DanhMuc[]),
  ])
  const cha = new Map(dms.map((d) => [d.maDanhMuc, d.maDanhMucCha]))
  return kms.filter((km) => inPromotionScope(km, sp.maSKU, sp.maDanhMuc, (m) => cha.get(m) ?? null))
}

const moTaKm = (km: KhuyenMai) => `**${km.tenKhuyenMai}**${km.moTa ? ` — ${km.moTa}` : ''}`

// ---------------------------------------------------------------- một mặt hàng
const giaBan: YDinh = {
  id: 'sp-gia',
  nhom: 'hang-hoa',
  tieuDe: 'Giá một mặt hàng bao nhiêu?',
  cauMau: [
    'giá {sp} bao nhiêu',
    '{sp} bao nhiêu tiền',
    '{sp} giá nhiêu',
    'bán {sp} giá bao nhiêu',
    '{sp} mấy tiền',
    'giá bán của {sp}',
    'giá thùng {sp}',
    'giá {sp}',
    'cho hỏi giá {sp}',
  ],
  khaiNiemChinh: ['GIA_BAN'],
  quyen: ['HANG_HOA_XEM'],
  coTenHang: true,
  traLoi: async (ctx) => {
    const kq = await timSanPham(ctx)
    if (kq.loai === 'nhieu')
      return {
        khoi: [
          { loai: 'van-ban', noiDung: `Có ${kq.tong} mặt hàng khớp "${kq.ten}":` },
          {
            loai: 'bang',
            cot: [{ ten: 'Mặt hàng' }, { ten: 'Giá bán', phai: true }, { ten: 'Có thể bán', phai: true }],
            dong: kq.ds.map((s) => [
              s.tenSanPham,
              `${formatVnd(s.giaBan)}/${s.donVi.tenDonVi}`,
              formatQuantity(s.soLuongCoTheBan),
            ]),
            ghiChu:
              kq.tong > kq.ds.length
                ? `Còn ${kq.tong - kq.ds.length} mặt hàng nữa — gõ tên cụ thể hơn.`
                : undefined,
          },
        ],
        tenHangHoi: kq.ten,
      }
    if (kq.loai !== 'mot') return khongMotMon(kq, (t) => `giá ${t}`, 'giá')
    const sp = kq.sp
    const khoi: Khoi[] = [
      {
        loai: 'van-ban',
        noiDung: `**${sp.tenSanPham}** — giá bán **${formatVnd(sp.giaBan)}/${sp.donVi.tenDonVi}**.`,
      },
    ]
    if (sp.donViQuyDoi.length)
      khoi.push({
        loai: 'thong-so',
        muc: sp.donViQuyDoi.map((d) => ({
          nhan: `${d.tenDonVi} (${formatQuantity(d.heSoQuyDoi)} ${sp.donVi.tenDonVi})`,
          giaTri: formatVnd(d.giaBan),
        })),
      })
    const kms = await kmCuaSanPham(ctx, sp)
    if (kms.length)
      khoi.push({ loai: 'luu-y', noiDung: `Đang có khuyến mại: ${kms.map(moTaKm).join('; ')}`, tone: 'tot' })
    if (!sp.dangKinhDoanh) khoi.push({ loai: 'nhan', noiDung: 'Ngừng kinh doanh', tone: 'loi' })
    khoi.push(...nhanMoPhong(sp), linkSanPham(sp))
    return { khoi, sanPham: nho(sp), goiY: [`${sp.tenSanPham} còn bao nhiêu?`] }
  },
}

const tonKho: YDinh = {
  id: 'sp-ton',
  nhom: 'hang-hoa',
  tieuDe: 'Một mặt hàng còn bao nhiêu?',
  cauMau: [
    '{sp} còn bao nhiêu',
    'tồn kho {sp}',
    '{sp} còn hàng không',
    'còn {sp} không',
    '{sp} hết chưa',
    'kho còn bao nhiêu {sp}',
    'số lượng tồn của {sp}',
    '{sp} còn mấy',
    '{sp} có sẵn không',
  ],
  khaiNiemChinh: ['TON_KHO', 'HET_HANG'],
  quyen: ['HANG_HOA_XEM'],
  coTenHang: true,
  traLoi: async (ctx) => {
    const kq = await timSanPham(ctx)
    if (kq.loai === 'nhieu')
      return {
        khoi: [
          { loai: 'van-ban', noiDung: `Có ${kq.tong} mặt hàng khớp "${kq.ten}":` },
          {
            loai: 'bang',
            cot: [{ ten: 'Mặt hàng' }, { ten: 'Có thể bán', phai: true }, { ten: 'Tồn kho', phai: true }],
            dong: kq.ds.map((s) => [
              s.tenSanPham,
              qty(s.soLuongCoTheBan, s.donVi.tenDonVi),
              formatQuantity(s.soLuongTon),
            ]),
            ghiChu:
              kq.tong > kq.ds.length
                ? `Còn ${kq.tong - kq.ds.length} mặt hàng nữa — gõ tên cụ thể hơn.`
                : undefined,
          },
        ],
        tenHangHoi: kq.ten,
      }
    if (kq.loai !== 'mot') return khongMotMon(kq, (t) => `${t} còn bao nhiêu`, 'tồn kho')
    const sp = await ctx.api.sanPham(kq.sp.maSKU)
    const dv = sp.donVi.tenDonVi
    const het = isZero(sp.tonKho.soLuongCoTheBan)
    const khoi: Khoi[] = [
      {
        loai: 'van-ban',
        noiDung: het
          ? `**${sp.tenSanPham}** đang **hết hàng bán được**.`
          : `**${sp.tenSanPham}** còn **${qty(sp.tonKho.soLuongCoTheBan, dv)}** có thể bán.`,
      },
      {
        loai: 'thong-so',
        muc: [
          { nhan: 'Có thể bán', giaTri: qty(sp.tonKho.soLuongCoTheBan, dv), tone: het ? 'loi' : 'tot' },
          { nhan: 'Tồn kho (gồm lô hết hạn)', giaTri: qty(sp.tonKho.soLuongTon, dv) },
          ...(isZero(sp.tonKho.soLuongDaGiuCho)
            ? []
            : [{ nhan: 'Đang giữ cho khách', giaTri: qty(sp.tonKho.soLuongDaGiuCho, dv) }]),
          ...(isZero(sp.tonKho.soLuongDatHangChoNhap)
            ? []
            : [{ nhan: 'Đặt nhà cung cấp chờ về', giaTri: qty(sp.tonKho.soLuongDatHangChoNhap, dv) }]),
          ...(isZero(sp.soLuongHetHan)
            ? []
            : [{ nhan: 'Hết hạn chờ hủy', giaTri: qty(sp.soLuongHetHan, dv), tone: 'canh-bao' as const }]),
          ...(sp.tonKho.mucTonToiThieu
            ? [{ nhan: 'Định mức tối thiểu', giaTri: qty(sp.tonKho.mucTonToiThieu, dv) }]
            : []),
        ],
      },
    ]
    if (sp.loaiHang === 'COMBO')
      khoi.push({
        loai: 'luu-y',
        noiDung: 'Combo: "có thể bán" là số bộ ghép được từ tồn của các thành phần.',
      })
    khoi.push(...nhanMoPhong(sp), linkSanPham(sp))
    return {
      khoi,
      sanPham: nho(sp),
      goiY: sp.theoDoiHanSuDung ? [`Hạn sử dụng của ${sp.tenSanPham}?`] : [`Giá ${sp.tenSanPham} bao nhiêu?`],
    }
  },
}

const hanSuDung: YDinh = {
  id: 'sp-hsd',
  nhom: 'hang-hoa',
  tieuDe: 'Hạn sử dụng, các lô của một mặt hàng?',
  cauMau: [
    'hạn sử dụng của {sp}',
    '{sp} hạn sử dụng đến bao giờ',
    'hsd {sp}',
    'lô {sp}',
    '{sp} còn hạn không',
    'date của {sp}',
    'các lô của {sp}',
    '{sp} lô nào hết hạn trước',
  ],
  khaiNiemChinh: ['HSD', 'LO_HANG'],
  quyen: ['HANG_HOA_XEM'],
  coTenHang: true,
  traLoi: async (ctx) => {
    const kq = await timSanPham(ctx)
    if (kq.loai !== 'mot') return khongMotMon(kq, (t) => `hạn sử dụng của ${t}`, 'hạn sử dụng')
    const sp = await ctx.api.sanPham(kq.sp.maSKU)
    if (!sp.theoDoiHanSuDung)
      return {
        khoi: [
          {
            loai: 'van-ban',
            noiDung: `**${sp.tenSanPham}** không theo dõi hạn sử dụng (không quản lý theo lô HSD).`,
          },
        ],
        sanPham: nho(sp),
      }
    const lo = sp.lo.filter((l) => !isZero(l.soLuongTon))
    if (!lo.length)
      return {
        khoi: [
          { loai: 'van-ban', noiDung: `**${sp.tenSanPham}** hiện không còn lô nào trong kho.` },
          linkSanPham(sp),
        ],
        sanPham: nho(sp),
      }
    const canhBao = sp.soNgayCanhBaoHSD ?? 7
    const dv = sp.donVi.tenDonVi
    const dong = lo.slice(0, SO_DONG).map((l) => {
      const con = l.hanSuDung ? diffDays(l.hanSuDung, ctx.homNay) : null
      const tt = !l.banDuoc
        ? 'Không bán được'
        : con !== null && con <= canhBao
          ? `Sắp hết hạn (còn ${con} ngày)`
          : l.thuTuFefo === 1
            ? 'Bán trước'
            : con !== null
              ? `Còn ${con} ngày`
              : ''
      return [l.maLoHang, l.hanSuDung ? formatLocalDate(l.hanSuDung) : '—', qty(l.soLuongTon, dv), tt]
    })
    const dau = lo.find((l) => l.thuTuFefo === 1)
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: dau?.hanSuDung
            ? `**${sp.tenSanPham}** — lô bán tiếp theo hết hạn **${formatLocalDate(dau.hanSuDung)}**.`
            : `**${sp.tenSanPham}** — các lô còn trong kho:`,
        },
        {
          loai: 'bang',
          cot: [{ ten: 'Lô' }, { ten: 'HSD' }, { ten: 'Còn', phai: true }, { ten: 'Tình trạng' }],
          dong,
          ghiChu: lo.length > SO_DONG ? `Còn ${lo.length - SO_DONG} lô nữa.` : undefined,
        },
        ...nhanMoPhong(sp),
        linkSanPham(sp),
      ],
      sanPham: nho(sp),
    }
  },
}

const giaVon: YDinh = {
  id: 'sp-gia-von',
  nhom: 'hang-hoa',
  tieuDe: 'Giá vốn, biên lãi của một mặt hàng?',
  cauMau: [
    'giá vốn {sp}',
    '{sp} nhập giá bao nhiêu',
    'giá nhập của {sp}',
    'bán {sp} lời bao nhiêu một cái',
    'biên lãi {sp}',
    'vốn {sp} bao nhiêu',
    '{sp} lãi mỗi cái bao nhiêu',
    'bán {sp} lời bao nhiêu một hộp',
  ],
  khaiNiemChinh: ['GIA_VON', 'BIEN_LAI', 'LOI_NHUAN'],
  quyen: ['HANG_HOA_XEM', 'GIA_VON_XEM'],
  coTenHang: true,
  traLoi: async (ctx) => {
    const kq = await timSanPham(ctx)
    if (kq.loai !== 'mot') return khongMotMon(kq, (t) => `giá vốn ${t}`, 'giá vốn')
    const sp = await ctx.api.sanPham(kq.sp.maSKU)
    const gv = sp.giaVonBinhQuan ?? sp.giaVonThamKhao ?? null
    if (gv === null || gv === undefined)
      return {
        khoi: [{ loai: 'van-ban', noiDung: 'Máy chủ không trả giá vốn cho vai trò của bạn.' }],
        sanPham: nho(sp),
      }
    const bien = sp.giaBan > 0 ? ((sp.giaBan - gv) / sp.giaBan) * 100 : 0
    return {
      khoi: [
        {
          loai: 'thong-so',
          muc: [
            { nhan: 'Giá bán', giaTri: `${formatVnd(sp.giaBan)}/${sp.donVi.tenDonVi}` },
            {
              nhan:
                sp.giaVonBinhQuan !== null && sp.giaVonBinhQuan !== undefined
                  ? 'Giá vốn bình quân'
                  : 'Giá vốn tham khảo',
              giaTri: formatVnd(gv),
            },
            {
              nhan: 'Biên lãi gộp',
              giaTri: `${bien.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}% (${formatVnd(sp.giaBan - gv)})`,
              tone: bien < 5 ? 'loi' : 'tot',
            },
          ],
        },
        ...nhanMoPhong(sp),
        linkSanPham(sp),
      ],
      sanPham: nho(sp),
    }
  },
}

const thongTin: YDinh = {
  id: 'sp-thong-tin',
  nhom: 'hang-hoa',
  tieuDe: 'Thông tin một mặt hàng',
  cauMau: [
    'thông tin {sp}',
    'chi tiết {sp}',
    '{sp} thuộc nhóm nào',
    'mã hàng của {sp}',
    '{sp} đơn vị gì',
    'tra cứu {sp}',
    'tìm {sp}',
    'xem {sp}',
  ],
  khaiNiemChinh: ['THONG_TIN', 'NHOM_HANG', 'DON_VI'],
  quyen: ['HANG_HOA_XEM'],
  coTenHang: true,
  traLoi: (ctx) => traLoiTheSanPham(ctx),
}

/** Thẻ tóm tắt một mặt hàng — dùng cho "thông tin …" và khi người dùng chỉ gõ tên hàng. */
export async function traLoiTheSanPham(ctx: NguCanh): Promise<TraLoi> {
  const kq = await timSanPham(ctx)
  if (kq.loai === 'nhieu')
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `Có ${kq.tong} mặt hàng khớp "${kq.ten}":` },
        {
          loai: 'bang',
          cot: [{ ten: 'Mặt hàng' }, { ten: 'Giá bán', phai: true }, { ten: 'Có thể bán', phai: true }],
          dong: kq.ds.map((s) => [
            s.tenSanPham,
            formatVnd(s.giaBan),
            qty(s.soLuongCoTheBan, s.donVi.tenDonVi),
          ]),
          ghiChu:
            kq.tong > kq.ds.length
              ? `Còn ${kq.tong - kq.ds.length} mặt hàng nữa — gõ tên cụ thể hơn.`
              : undefined,
        },
      ],
      tenHangHoi: kq.ten,
    }
  if (kq.loai !== 'mot') return khongMotMon(kq, (t) => `thông tin ${t}`, 'thông tin')
  const sp = kq.sp
  const het = isZero(sp.soLuongCoTheBan)
  return {
    khoi: [
      { loai: 'van-ban', noiDung: `**${sp.tenSanPham}**` },
      {
        loai: 'thong-so',
        muc: [
          { nhan: 'Mã hàng', giaTri: sp.maSKU },
          {
            nhan: 'Nhóm hàng',
            giaTri: sp.tenDanhMucCha ? `${sp.tenDanhMucCha} › ${sp.tenDanhMuc}` : sp.tenDanhMuc,
          },
          ...(sp.tenThuongHieu ? [{ nhan: 'Thương hiệu', giaTri: sp.tenThuongHieu }] : []),
          { nhan: 'Giá bán', giaTri: `${formatVnd(sp.giaBan)}/${sp.donVi.tenDonVi}` },
          ...sp.donViQuyDoi.map((d) => ({ nhan: `Giá ${d.tenDonVi}`, giaTri: formatVnd(d.giaBan) })),
          {
            nhan: 'Có thể bán',
            giaTri: qty(sp.soLuongCoTheBan, sp.donVi.tenDonVi),
            tone: het ? 'loi' : 'tot',
          },
          ...(sp.hsdGanNhat ? [{ nhan: 'HSD lô bán tiếp', giaTri: formatLocalDate(sp.hsdGanNhat) }] : []),
          { nhan: 'Trạng thái', giaTri: sp.dangKinhDoanh ? 'Đang kinh doanh' : 'Ngừng kinh doanh' },
        ],
      },
      ...nhanMoPhong(sp),
      linkSanPham(sp),
    ],
    sanPham: nho(sp),
    goiY: [
      `${sp.tenSanPham} còn bao nhiêu?`,
      ...(sp.theoDoiHanSuDung ? [`Hạn sử dụng của ${sp.tenSanPham}?`] : []),
    ],
  }
}

const khuyenMai: YDinh = {
  id: 'sp-km',
  nhom: 'hang-hoa',
  tieuDe: 'Đang có khuyến mại gì?',
  cauMau: [
    'đang có khuyến mãi gì',
    'khuyến mại đang chạy',
    'chương trình khuyến mãi hôm nay',
    '{sp} có khuyến mãi không',
    '{sp} đang giảm giá không',
    'khuyến mãi của {sp}',
    'có chương trình gì không',
    'hôm nay giảm giá món nào',
  ],
  khaiNiemChinh: ['KHUYEN_MAI', 'GIAM_GIA'],
  quyen: ['BAN_HANG'],
  coTenHang: true,
  traLoi: async (ctx) => {
    if (ctx.tenHang.trim() || (ctx.daiTu && ctx.triNho.sanPhamTruoc)) {
      const kq = await timSanPham(ctx)
      if (kq.loai !== 'mot') return khongMotMon(kq, (t) => `${t} có khuyến mại không`, 'khuyến mại')
      const kms = await kmCuaSanPham(ctx, kq.sp)
      return {
        khoi: kms.length
          ? [
              { loai: 'van-ban', noiDung: `**${kq.sp.tenSanPham}** đang có ${kms.length} khuyến mại:` },
              { loai: 'buoc', buoc: kms.map(moTaKm) },
            ]
          : [{ loai: 'van-ban', noiDung: `**${kq.sp.tenSanPham}** hiện không có khuyến mại nào đang chạy.` }],
        sanPham: nho(kq.sp),
      }
    }
    const kms = await ctx.api.khuyenMaiDangApDung()
    if (!kms.length)
      return { khoi: [{ loai: 'van-ban', noiDung: 'Hiện không có khuyến mại nào đang chạy.' }] }
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `Đang chạy **${kms.length}** khuyến mại (màn hình bán hàng tự áp):` },
        {
          loai: 'bang',
          cot: [{ ten: 'Khuyến mại' }, { ten: 'Ưu đãi' }, { ten: 'Đến ngày' }],
          dong: kms
            .slice(0, SO_DONG)
            .map((k) => [k.tenKhuyenMai, k.moTa ?? '', formatInstantDate(k.hieuLucDen)]),
          ghiChu: kms.length > SO_DONG ? `Còn ${kms.length - SO_DONG} khuyến mại nữa.` : undefined,
        },
        ...(ctx.can('KHUYEN_MAI_QUAN_LY')
          ? [{ loai: 'lien-ket' as const, muc: [{ nhan: 'Mở Khuyến mại', duongDan: '/khuyen-mai' }] }]
          : []),
      ],
    }
  },
}

/** Ngày VN của một thời điểm UTC (hiệu lực đến 23:59:59.999 giờ VN). */
const formatInstantDate = (iso: string) => formatLocalDate(businessDate(iso))

// ---------------------------------------------------------------- danh sách
const bangSanPham = (ds: SanPhamListItem[], tong: number, cotThem: 'nhom' | 'ton'): Khoi => ({
  loai: 'bang',
  cot: [{ ten: 'Mặt hàng' }, cotThem === 'nhom' ? { ten: 'Nhóm' } : { ten: 'Có thể bán', phai: true }],
  dong: ds.map((s) => [
    s.tenSanPham,
    cotThem === 'nhom' ? s.tenDanhMuc : qty(s.soLuongCoTheBan, s.donVi.tenDonVi),
  ]),
  ghiChu: tong > ds.length ? `Còn ${tong - ds.length} mặt hàng nữa.` : undefined,
})

const hetHang: YDinh = {
  id: 'ds-het-hang',
  nhom: 'hang-hoa',
  tieuDe: 'Hàng nào đang hết?',
  cauMau: [
    'hàng nào hết hàng',
    'những món đã hết',
    'danh sách hết hàng',
    'mặt hàng nào cháy hàng',
    'có món nào hết không',
    'hết hàng những gì',
    'món nào không còn hàng',
  ],
  khaiNiemChinh: ['HET_HANG'],
  quyen: ['HANG_HOA_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.sanPhamList({ tonKho: 'HET_HANG', dangKinhDoanh: true, pageSize: SO_DONG })
    if (!r.meta.total)
      return { khoi: [{ loai: 'van-ban', noiDung: 'Không có mặt hàng đang kinh doanh nào hết hàng.' }] }
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `Có **${r.meta.total}** mặt hàng đang kinh doanh hết hàng bán được:` },
        bangSanPham(r.data, r.meta.total, 'nhom'),
        {
          loai: 'lien-ket',
          muc: [{ nhan: 'Xem tất cả', duongDan: '/hang-hoa?tonKho=HET_HANG&dangKinhDoanh=true' }],
        },
      ],
      goiY: ctx.can('AI_XEM') ? ['Nên nhập hàng gì?'] : undefined,
    }
  },
}

const duoiDinhMuc: YDinh = {
  id: 'ds-duoi-dinh-muc',
  nhom: 'hang-hoa',
  tieuDe: 'Hàng nào sắp hết (dưới định mức)?',
  cauMau: [
    'hàng nào sắp hết hàng',
    'món nào dưới định mức',
    'hàng nào tồn thấp',
    'danh sách dưới mức tồn tối thiểu',
    'sắp hết hàng những món nào',
  ],
  khaiNiemChinh: ['DINH_MUC'],
  quyen: ['HANG_HOA_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.sanPhamList({ tonKho: 'DUOI_DINH_MUC', dangKinhDoanh: true, pageSize: SO_DONG })
    if (!r.meta.total)
      return {
        khoi: [
          {
            loai: 'van-ban',
            noiDung:
              'Không có mặt hàng nào dưới định mức tồn tối thiểu (chỉ tính hàng đã đặt định mức trên trang mặt hàng).',
          },
          ...(ctx.can('AI_XEM')
            ? [
                {
                  loai: 'luu-y' as const,
                  noiDung:
                    'AI › Cảnh báo tồn kho dùng dự báo bán để báo nguy cơ hết hàng, không cần đặt định mức.',
                },
                {
                  loai: 'lien-ket' as const,
                  muc: [{ nhan: 'Cảnh báo tồn kho', duongDan: '/ai/canh-bao-ton-kho' }],
                },
              ]
            : []),
        ],
      }
    return {
      khoi: [
        { loai: 'van-ban', noiDung: `Có **${r.meta.total}** mặt hàng dưới định mức tồn tối thiểu:` },
        bangSanPham(r.data, r.meta.total, 'ton'),
        {
          loai: 'lien-ket',
          muc: [{ nhan: 'Xem tất cả', duongDan: '/hang-hoa?tonKho=DUOI_DINH_MUC&dangKinhDoanh=true' }],
        },
      ],
    }
  },
}

const sapHetHan: YDinh = {
  id: 'ds-sap-het-han',
  nhom: 'hang-hoa',
  tieuDe: 'Lô nào sắp hết hạn?',
  cauMau: [
    'hàng nào sắp hết hạn',
    'lô cận date',
    'món nào gần hết hạn',
    'danh sách sắp hết hạn',
    'hàng cận hạn',
    'lô nào sắp hết hạn sử dụng',
    'có gì sắp quá date không',
  ],
  khaiNiemChinh: ['HET_HAN', 'SAP', 'HSD'],
  quyen: ['HANG_HOA_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.loHangList({ hanDung: 'SAP_HET_HAN', conTon: true, pageSize: SO_DONG })
    if (!r.meta.total) return { khoi: [{ loai: 'van-ban', noiDung: 'Không có lô nào sắp hết hạn.' }] }
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Có **${r.meta.total}** lô sắp hết hạn (bán trước, hoặc cân nhắc giảm giá):`,
        },
        {
          loai: 'bang',
          cot: [{ ten: 'Mặt hàng' }, { ten: 'HSD' }, { ten: 'Còn', phai: true }],
          dong: r.data.map((l) => [
            l.tenSanPham,
            l.hanSuDung ? `${formatLocalDate(l.hanSuDung)} (${diffDays(l.hanSuDung, ctx.homNay)} ngày)` : '—',
            qty(l.soLuongTon, l.donVi.tenDonVi),
          ]),
          ghiChu: r.meta.total > r.data.length ? `Còn ${r.meta.total - r.data.length} lô nữa.` : undefined,
        },
        { loai: 'lien-ket', muc: [{ nhan: 'Xem tất cả', duongDan: '/hang-hoa?hanDung=SAP_HET_HAN' }] },
      ],
      goiY: ctx.can('AI_XEM') ? ['Nên giảm giá lô nào?'] : undefined,
    }
  },
}

const daHetHan: YDinh = {
  id: 'ds-het-han',
  nhom: 'hang-hoa',
  tieuDe: 'Lô nào đã hết hạn chờ hủy?',
  cauMau: [
    'hàng nào đã hết hạn',
    'lô quá date chưa hủy',
    'hàng hết hạn còn trong kho',
    'có lô nào hết hạn không',
    'món nào quá hạn rồi',
  ],
  khaiNiemChinh: ['HET_HAN'],
  quyen: ['HANG_HOA_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.loHangList({ hanDung: 'HET_HAN', conTon: true, pageSize: SO_DONG })
    if (!r.meta.total) return { khoi: [{ loai: 'van-ban', noiDung: 'Không còn lô hết hạn nào trong kho.' }] }
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Còn **${r.meta.total}** lô đã hết hạn trong kho (bị chặn bán, chờ xuất hủy):`,
        },
        {
          loai: 'bang',
          cot: [{ ten: 'Mặt hàng' }, { ten: 'HSD' }, { ten: 'Còn', phai: true }],
          dong: r.data.map((l) => [
            l.tenSanPham,
            l.hanSuDung ? formatLocalDate(l.hanSuDung) : '—',
            qty(l.soLuongTon, l.donVi.tenDonVi),
          ]),
          ghiChu: r.meta.total > r.data.length ? `Còn ${r.meta.total - r.data.length} lô nữa.` : undefined,
        },
        ...(ctx.can('XUAT_HUY')
          ? [
              {
                loai: 'lien-ket' as const,
                muc: [{ nhan: 'Lập phiếu xuất hủy', duongDan: '/hang-hoa/xuat-huy' }],
              },
            ]
          : [{ loai: 'luu-y' as const, noiDung: 'Báo quản lý / thủ kho để xuất hủy.' }]),
      ],
    }
  },
}

const demMatHang: YDinh = {
  id: 'ds-so-mat-hang',
  nhom: 'hang-hoa',
  tieuDe: 'Cửa hàng có bao nhiêu mặt hàng?',
  cauMau: [
    'cửa hàng có bao nhiêu mặt hàng',
    'tổng số sản phẩm',
    'đang bán bao nhiêu món',
    'có tất cả bao nhiêu mã hàng',
    'bao nhiêu sản phẩm đang kinh doanh',
  ],
  khaiNiemChinh: ['SAN_PHAM', 'DEM'],
  quyen: ['HANG_HOA_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.sanPhamList({ dangKinhDoanh: true, pageSize: 1 })
    return {
      khoi: [
        {
          loai: 'van-ban',
          noiDung: `Cửa hàng đang kinh doanh **${r.meta.total.toLocaleString('vi-VN')}** mặt hàng.`,
        },
        {
          loai: 'thong-so',
          muc: [
            {
              nhan: 'Hết hàng bán được',
              giaTri: String(r.meta.tongHop.soHetHang),
              tone: r.meta.tongHop.soHetHang ? 'canh-bao' : 'tot',
            },
            {
              nhan: 'Còn lô hết hạn chờ hủy',
              giaTri: String(r.meta.tongHop.soCoLoHetHan),
              tone: r.meta.tongHop.soCoLoHetHan ? 'canh-bao' : 'tot',
            },
          ],
        },
        ...(r.meta.tongHop.coDuLieuMoPhong
          ? [{ loai: 'nhan' as const, noiDung: 'Có dữ liệu mô phỏng', tone: 'canh-bao' as const }]
          : []),
      ],
      goiY: ['Hàng nào đang hết?', 'Giá trị hàng tồn kho bao nhiêu?'],
    }
  },
}

const giaTriTon: YDinh = {
  id: 'ds-gia-tri-ton',
  nhom: 'hang-hoa',
  tieuDe: 'Giá trị hàng tồn kho bao nhiêu?',
  cauMau: [
    'giá trị tồn kho bao nhiêu',
    'tổng tiền hàng trong kho',
    'hàng tồn trị giá bao nhiêu',
    'kho đang giữ bao nhiêu tiền hàng',
    'giá trị hàng tồn theo giá vốn',
  ],
  khaiNiemChinh: ['GIA_TRI'],
  quyen: ['HANG_HOA_XEM'],
  traLoi: async (ctx) => {
    const r = await ctx.api.sanPhamList({ pageSize: 1 })
    const t = r.meta.tongHop
    return {
      khoi: [
        {
          loai: 'thong-so',
          muc: [
            { nhan: 'Tồn kho theo giá bán', giaTri: formatVnd(t.giaTriTonTheoGiaBan) },
            ...(t.giaTriTonTheoGiaVon !== undefined
              ? [{ nhan: 'Tồn kho theo giá vốn', giaTri: formatVnd(t.giaTriTonTheoGiaVon) }]
              : []),
          ],
        },
        ...(t.giaTriTonTheoGiaVon === undefined
          ? [
              {
                loai: 'luu-y' as const,
                noiDung: 'Giá trị theo giá vốn chỉ hiện với vai trò được xem giá vốn.',
              },
            ]
          : []),
        ...(t.coDuLieuMoPhong
          ? [{ loai: 'nhan' as const, noiDung: 'Có dữ liệu mô phỏng', tone: 'canh-bao' as const }]
          : []),
      ],
    }
  },
}

export const Y_DINH_HANG_HOA: YDinh[] = [
  giaBan,
  tonKho,
  hanSuDung,
  giaVon,
  thongTin,
  khuyenMai,
  hetHang,
  duoiDinhMuc,
  sapHetHan,
  daHetHan,
  demMatHang,
  giaTriTon,
]
