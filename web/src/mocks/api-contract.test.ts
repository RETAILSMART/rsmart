/**
 * Test HỢP ĐỒNG API (Phase 5: backend thật phải pass cùng bộ test này).
 * Các con số được đối chiếu với một phép tính ĐỘC LẬP ngay trong test (đọc thẳng dữ liệu demo, BigInt),
 * không dùng lại domain/fefo.ts — để một lỗi trong logic FEFO không thể tự "xác nhận" chính nó.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet } from '../api/client.ts'
import type {
  CauHinh,
  CuaHang,
  DanhMuc,
  ItemResponse,
  LichSuGiaDong,
  ListResponse,
  SanPhamChiTiet,
  SanPhamListItem,
  SanPhamListMeta,
  TheKhoDong,
  ThuongHieu,
} from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { ENV } from '../config/env.ts'
import { addDays, todayVN } from '../domain/date.ts'
import { collection } from './db.ts'

type ListQuery = Record<string, string | number | boolean | undefined>
const list = (query: ListQuery) => apiGet<ListResponse<SanPhamListItem, SanPhamListMeta>>('/san-pham', query)

async function listAll(query: ListQuery = {}): Promise<SanPhamListItem[]> {
  const out: SanPhamListItem[] = []
  for (let currentItem = 0; ; currentItem += 100) {
    const page = await list({ ...query, pageSize: 100, currentItem })
    out.push(...page.data)
    if (out.length >= page.meta.total) return out
  }
}

const TODAY = todayVN(new Date(), ENV.demoToday)

/** Số lượng → phần nghìn (dữ liệu demo tối đa 3 chữ số thập phân). */
function milli(value: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(value)
  if (!m) throw new Error(`Số lượng ngoài giả định của test: ${value}`)
  return BigInt(m[1] ?? '0') * 1000n + BigInt((m[2] ?? '').padEnd(3, '0'))
}
const fromMilli = (v: bigint) => {
  const s = (v / 1000n).toString()
  const frac = (v % 1000n).toString().padStart(3, '0').replace(/0+$/, '')
  return frac ? `${s}.${frac}` : s
}
/** round(số lượng × đơn giá), 0,5 lên. */
const amount = (qty: string, price: number) => (milli(qty) * BigInt(price) + 500n) / 1000n

/** Kết quả mong đợi cho từng SKU, tính độc lập từ Lo_hang + Ton_kho + Cau_hinh. */
async function expectedStock() {
  const [lots, ton, [cfg]] = await Promise.all([
    collection('Lo_hang'),
    collection('Ton_kho'),
    collection('Cau_hinh'),
  ])
  const stopDate = addDays(TODAY, cfg?.tonKho.soNgayNgungBanTruocHSD ?? 0)
  const out = new Map<string, { coTheBan: string; hetHan: string; soLoHetHan: number; hsd: string | null }>()
  for (const t of ton) {
    const mine = lots.filter((l) => l.maSKU === t.maSKU && milli(l.soLuongTon) > 0n)
    const sellable = mine.filter(
      (l) => l.trangThai === 'HOAT_DONG' && (l.hanSuDung === null || l.hanSuDung > stopDate),
    )
    const expired = mine.filter((l) => l.hanSuDung !== null && l.hanSuDung <= stopDate)
    const sum = (ls: typeof mine) => ls.reduce((s, l) => s + milli(l.soLuongTon), 0n)
    const free = sum(sellable) - milli(t.soLuongDaGiuCho)
    const dated = sellable
      .map((l) => l.hanSuDung)
      .filter((d): d is string => d !== null)
      .sort()
    out.set(t.maSKU, {
      coTheBan: fromMilli(free > 0n ? free : 0n),
      hetHan: fromMilli(sum(expired)),
      soLoHetHan: expired.length,
      hsd: dated[0] ?? null,
    })
  }
  return out
}

afterEach(() => resetDemoSession())

describe('GET /api/v1/san-pham — phân trang & kiểu dữ liệu', () => {
  it('phân trang pageSize/currentItem, tổng 696 sản phẩm, mặc định sắp theo mã hàng', async () => {
    const p1 = await list({ pageSize: 20, currentItem: 0 })
    expect(p1.meta).toMatchObject({ total: 696, pageSize: 20, currentItem: 0 })
    expect(p1.data).toHaveLength(20)
    expect(p1.data[0]?.maSKU).toBe('SP000001')
    const last = await list({ pageSize: 20, currentItem: 680 })
    expect(last.data).toHaveLength(16)
    const codes = [...p1.data, ...last.data].map((x) => x.maSKU)
    expect([...codes].sort()).toEqual(codes)
    expect((await list({})).meta).toMatchObject({ total: 696, pageSize: 20, currentItem: 0 })
  })

  it('kiểu dữ liệu đúng hợp đồng; không bao giờ trả giaVonThamKhao trong danh sách', async () => {
    for (const item of (await list({ pageSize: 100 })).data) {
      expect(item).not.toHaveProperty('giaVonThamKhao')
      expect(Number.isInteger(item.giaBan)).toBe(true)
      for (const q of [item.soLuongTon, item.soLuongCoTheBan, item.soLuongHetHan])
        expect(q).toMatch(/^\d+(\.\d+)?$/)
      expect(item.hsdGanNhat === null || /^\d{4}-\d{2}-\d{2}$/.test(item.hsdGanNhat)).toBe(true)
    }
    const coca = (await list({ q: 'SP000580' })).data[0]
    expect(coca?.donViQuyDoi).toEqual([
      { maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 288000, maVach: '2010005800244', tenDonVi: 'Thùng' },
    ])
  })

  it('tham số sai → lỗi 400 có mã lỗi nghiệp vụ, không tự sửa', async () => {
    const bad: ListQuery[] = [
      { pageSize: 101 },
      { pageSize: 0 },
      { pageSize: 'abc' },
      { currentItem: -1 },
      { tonKho: 'CON' },
      { hanDung: 'HET' },
      { dangKinhDoanh: 'co' },
      { orderBy: 'giaVonBinhQuan' },
      { orderDirection: 'up' },
      { maDanhMuc: 'DM_KHONG_CO' },
      { maThuongHieu: 'TH_KHONG_CO' },
    ]
    for (const query of bad) {
      const err = await list(query).catch((e: unknown) => e)
      expect(err, JSON.stringify(query)).toBeInstanceOf(ApiError)
      expect(err).toMatchObject({ status: 400, code: 'THAM_SO_KHONG_HOP_LE' })
    }
  })
})

describe('GET /api/v1/san-pham — số liệu tồn kho đúng tuyệt đối', () => {
  it('có thể bán / hết hạn / HSD gần nhất của TỪNG SKU khớp phép tính độc lập', async () => {
    const [items, expected] = await Promise.all([listAll(), expectedStock()])
    expect(items).toHaveLength(696)
    for (const it of items) {
      const exp = expected.get(it.maSKU) ?? { coTheBan: '0', hetHan: '0', soLoHetHan: 0, hsd: null }
      expect(
        {
          coTheBan: it.soLuongCoTheBan,
          hetHan: it.soLuongHetHan,
          soLoHetHan: it.soLoHetHanConTon,
          hsd: it.hsdGanNhat,
        },
        it.maSKU,
      ).toEqual(exp)
    }
  })

  it('tồn kho (Ton_kho) = Σ tồn các lô cho mọi SKU (bất biến B-03)', async () => {
    const [items, lots] = await Promise.all([listAll(), collection('Lo_hang')])
    for (const it of items) {
      const sum = lots.filter((l) => l.maSKU === it.maSKU).reduce((s, l) => s + milli(l.soLuongTon), 0n)
      expect(milli(it.soLuongTon), it.maSKU).toBe(sum)
    }
  })

  it('tổng hợp trên toàn bộ kết quả lọc: giá trị tồn theo giá bán/giá vốn, số hết hàng, số có lô hết hạn', async () => {
    const [r, items, ton] = await Promise.all([list({ pageSize: 5 }), listAll(), collection('Ton_kho')])
    const tonBy = new Map(ton.map((t) => [t.maSKU, t]))
    const giaBan = items.reduce((s, it) => s + amount(it.soLuongTon, it.giaBan), 0n)
    const giaVon = items.reduce(
      (s, it) => s + amount(it.soLuongTon, tonBy.get(it.maSKU)?.giaVonBinhQuan ?? 0),
      0n,
    )
    expect(r.meta.tongHop).toEqual({
      giaTriTonTheoGiaBan: Number(giaBan),
      giaTriTonTheoGiaVon: Number(giaVon),
      soHetHang: items.filter((it) => milli(it.soLuongCoTheBan) === 0n).length,
      soCoLoHetHan: items.filter((it) => it.soLoHetHanConTon > 0).length,
      coDuLieuMoPhong: true,
    })
    expect(r.meta.tongHop.soCoLoHetHan).toBeGreaterThan(0) // dữ liệu demo có lô hết hạn chờ hủy
  })
})

describe('GET /api/v1/san-pham — bộ lọc & sắp xếp', () => {
  it('tìm không dấu theo tên, theo mã cũ, mã vạch', async () => {
    const bia = await list({ q: 'bia lon', pageSize: 100 })
    expect(bia.meta.total).toBe(6)
    expect(bia.data.every((x) => x.hanCheDoTuoi === 18)).toBe(true)
    const suaTuoi = await list({ q: 'sua tuoi', pageSize: 100 })
    expect(suaTuoi.data.length).toBeGreaterThan(0)
    expect(suaTuoi.data.every((x) => x.tenSanPham.toLowerCase().includes('sữa tươi'))).toBe(true)
    const sp201 = (await list({ q: 'SP_201' })).data[0]
    expect(sp201?.maSKU).toBe('SP000201')
    expect((await list({ q: sp201?.maVach ?? '' })).data.map((x) => x.maSKU)).toEqual(['SP000201'])
    expect((await list({ q: '2010005800244' })).data.map((x) => x.maSKU)).toEqual(['SP000580']) // mã vạch thùng
    expect((await list({ q: 'khongtontai' })).meta.total).toBe(0)
  })

  it('nhóm hàng gồm mọi nhóm con: nhóm cha = Σ các nhóm lá', async () => {
    const bia = await listAll({ maDanhMuc: 'DM_BIA' })
    expect(bia).toHaveLength(6)
    expect(bia.every((x) => x.maDanhMuc === 'DM_BIA')).toBe(true)
    const danhMuc = (await apiGet<ItemResponse<DanhMuc[]>>('/danh-muc')).data
    const doUong = await listAll({ maDanhMuc: 'DM_DO_UONG' })
    const children = danhMuc.filter((d) => d.maDanhMucCha === 'DM_DO_UONG')
    expect(children.length).toBeGreaterThan(1)
    expect(doUong).toHaveLength(children.reduce((s, d) => s + d.soSanPham, 0))
    expect(doUong.every((x) => children.some((c) => c.maDanhMuc === x.maDanhMuc))).toBe(true)
    // kết hợp với tìm kiếm
    expect(
      (await list({ maDanhMuc: 'DM_DO_UONG', q: 'tiger' })).data.every((x) => x.maDanhMuc === 'DM_BIA'),
    ).toBe(true)
  })

  it('tồn kho: CON_HANG + HET_HANG = toàn bộ, phân loại theo "có thể bán"', async () => {
    const con = await listAll({ tonKho: 'CON_HANG' })
    const het = await listAll({ tonKho: 'HET_HANG' })
    expect(con.length + het.length).toBe(696)
    expect(con.every((x) => milli(x.soLuongCoTheBan) > 0n)).toBe(true)
    expect(het.every((x) => x.soLuongCoTheBan === '0')).toBe(true)
  })

  it('hạn dùng: có lô hết hạn / lô bán tiếp theo sắp hết hạn / không theo dõi', async () => {
    const [cfg] = await collection('Cau_hinh')
    const warnDays = cfg?.tonKho.soNgayCanhBaoHetHan ?? 0
    const coLoHetHan = await listAll({ hanDung: 'CO_LO_HET_HAN' })
    expect(coLoHetHan.length).toBe((await list({})).meta.tongHop.soCoLoHetHan)
    expect(coLoHetHan.every((x) => x.soLoHetHanConTon > 0 && milli(x.soLuongHetHan) > 0n)).toBe(true)
    const sapHet = await listAll({ hanDung: 'SAP_HET_HAN' })
    for (const x of sapHet) {
      const days = x.soNgayCanhBaoHSD ?? warnDays
      expect(x.hsdGanNhat! > TODAY && x.hsdGanNhat! <= addDays(TODAY, days), x.maSKU).toBe(true)
    }
    const khong = await listAll({ hanDung: 'KHONG_THEO_DOI' })
    expect(khong.length).toBe(179)
    expect(khong.every((x) => !x.theoDoiHanSuDung && x.hsdGanNhat === null)).toBe(true)
  })

  it('thương hiệu & trạng thái kinh doanh', async () => {
    const brands = (await apiGet<ItemResponse<ThuongHieu[]>>('/thuong-hieu')).data
    const top = brands.find((b) => b.maThuongHieu === 'TH_RSMART_GOOD')
    expect(top?.soSanPham).toBe(246)
    const byBrand = await listAll({ maThuongHieu: 'TH_RSMART_GOOD' })
    expect(byBrand).toHaveLength(246)
    expect(byBrand.every((x) => x.maThuongHieu === 'TH_RSMART_GOOD')).toBe(true)
    expect(brands.every((b) => b.soSanPham > 0)).toBe(true)
    expect((await list({ dangKinhDoanh: true })).meta.total).toBe(696)
    expect((await list({ dangKinhDoanh: false })).meta.total).toBe(0)
  })

  it('sắp xếp theo giá bán / tên (tiếng Việt) / HSD (rỗng luôn xếp cuối)', async () => {
    const desc = await listAll({ orderBy: 'giaBan', orderDirection: 'desc' })
    for (let i = 1; i < desc.length; i++) {
      const [a, b] = [desc[i - 1]!, desc[i]!]
      expect(a.giaBan > b.giaBan || (a.giaBan === b.giaBan && a.maSKU < b.maSKU)).toBe(true)
    }
    const names = (await list({ orderBy: 'tenSanPham', pageSize: 100 })).data.map((x) => x.tenSanPham)
    const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })
    expect([...names].sort(collator.compare)).toEqual(names)
    for (const dir of ['asc', 'desc'] as const) {
      const hsd = await listAll({ orderBy: 'hsdGanNhat', orderDirection: dir })
      const firstNull = hsd.findIndex((x) => x.hsdGanNhat === null)
      expect(hsd.slice(firstNull).every((x) => x.hsdGanNhat === null)).toBe(true)
      const dated = hsd.slice(0, firstNull).map((x) => x.hsdGanNhat!)
      const sorted = [...dated].sort()
      expect(dated).toEqual(dir === 'asc' ? sorted : sorted.reverse())
    }
  })
})

describe('GET /api/v1/san-pham/:maSKU và các tab chi tiết', () => {
  it('lô theo thứ tự FEFO, đánh số bán trước đúng các lô còn bán được', async () => {
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000001')).data
    expect(sp.maSKU).toBe('SP000001')
    expect(sp.lo.length).toBeGreaterThan(0)
    const hsd = sp.lo.map((l) => l.hanSuDung ?? '9999-12-31')
    expect([...hsd].sort()).toEqual(hsd)
    const sellable = sp.lo.filter((l) => l.banDuoc)
    expect(sellable.map((l) => l.thuTuFefo)).toEqual(sellable.map((_, i) => i + 1))
    expect(sp.lo.filter((l) => !l.banDuoc).every((l) => l.thuTuFefo === null)).toBe(true)
    expect(sp.tonKho.soLuongCoTheBan).toBe(sp.soLuongCoTheBan)
    expect(sp.lo.every((l) => l.tenNhaCungCap !== null && Number.isInteger(l.giaNhap))).toBe(true)
    expect(Number.isInteger(sp.giaVonThamKhao)).toBe(true)
  })

  it('không tìm thấy → 404 có mã lỗi', async () => {
    for (const path of [
      '/san-pham/SP999999',
      '/san-pham/SP999999/the-kho',
      '/san-pham/SP999999/lich-su-gia',
    ]) {
      const err = await apiGet(path).catch((e: unknown) => e)
      expect(err, path).toMatchObject({ status: 404, code: 'KHONG_TIM_THAY_SAN_PHAM' })
    }
  })

  it('thẻ kho: mới nhất trước, phân trang; Σ thay đổi = tồn hiện tại (sổ kho là nguồn sự thật)', async () => {
    const theKho = await collection('The_kho')
    const sku = 'SP000001'
    const rows = await apiGet<ListResponse<TheKhoDong>>(`/san-pham/${sku}/the-kho`, { pageSize: 100 })
    expect(rows.meta.total).toBe(theKho.filter((t) => t.maSKU === sku).length)
    const order = rows.data.map((r) => r.thuTu)
    expect([...order].sort((a, b) => b - a)).toEqual(order)
    const sp = (await list({ q: sku })).data[0]!
    expect(rows.data.reduce((s, r) => s + milli(r.soLuongThayDoi), 0n)).toBe(milli(sp.soLuongTon))
    expect(rows.data[0]?.tonSauGiaoDich).toBe(sp.soLuongTon)
  })

  it('lịch sử giá: đúng 1 giá đang hiệu lực mỗi đơn vị và bằng giá hiện tại (B-08)', async () => {
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000580')).data
    const ls = (await apiGet<ListResponse<LichSuGiaDong>>('/san-pham/SP000580/lich-su-gia')).data
    const current = ls.filter((r) => r.hieuLucDen === null)
    expect(current.map((r) => r.maDonVi).sort()).toEqual(
      [sp.maDonVi, ...sp.donViQuyDoi.map((d) => d.maDonVi)].sort(),
    )
    for (const r of current) {
      const price =
        r.maDonVi === sp.maDonVi ? sp.giaBan : sp.donViQuyDoi.find((d) => d.maDonVi === r.maDonVi)?.giaBan
      expect(r.giaBan, r.maDonVi).toBe(price)
    }
  })
})

describe('Nhóm hàng, thương hiệu, cửa hàng, cấu hình', () => {
  it('nhóm hàng: số sản phẩm gồm nhóm con; tổng các nhóm gốc = 696', async () => {
    const danhMuc = (await apiGet<ItemResponse<DanhMuc[]>>('/danh-muc')).data
    expect(danhMuc.filter((d) => d.maDanhMucCha === null).reduce((s, d) => s + d.soSanPham, 0)).toBe(696)
    for (const parent of danhMuc.filter((d) => !d.laDanhMucLa)) {
      const kids = danhMuc.filter((d) => d.maDanhMucCha === parent.maDanhMuc)
      expect(
        kids.reduce((s, d) => s + d.soSanPham, 0),
        parent.maDanhMuc,
      ).toBe(parent.soSanPham)
    }
  })

  it('cửa hàng & cấu hình', async () => {
    const store = await apiGet<ItemResponse<CuaHang>>('/cua-hang/hien-tai')
    expect(store.data).toMatchObject({ tenCuaHang: 'RSMart', diaChi: '120 Tôn Đức Thắng', hoatDong24h: true })
    const cfg = await apiGet<ItemResponse<CauHinh>>('/cau-hinh')
    expect(cfg.data.tonKho).toMatchObject({ soNgayCanhBaoHetHan: 7, soNgayNgungBanTruocHSD: 0 })
    expect(cfg.data.thue.phuongPhapKeKhai).toBe('HO_KINH_DOANH')
  })
})
