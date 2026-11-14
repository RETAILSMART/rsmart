/**
 * Test hợp đồng các thao tác GHI (Sprint UI-1). Sau mỗi thao tác kiểm lại bất biến sổ kho trên TOÀN BỘ dữ liệu:
 * B-03 Ton_kho = Σ Lo_hang = Σ The_kho · B-04 0 ≤ tồn lô ≤ nhập · B-13 tonSauGiaoDich lũy kế, thuTu tăng dần duy nhất ·
 * B-08 đúng 1 giá hiệu lực/đơn vị = giá hiện tại · B-09 tối đa 1 sự kiện hết hàng đang mở/SKU.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type {
  ItemResponse,
  ListResponse,
  LoHangListItem,
  LoHangListMeta,
  PhieuKiemKho,
  PhieuNhap,
  PhieuXuatHuy,
  SanPhamChiTiet,
  SanPhamInput,
  SanPhamListItem,
  SanPhamListMeta,
} from '../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../auth/demoSession.ts'
import { ENV } from '../config/env.ts'
import { todayVN } from '../domain/date.ts'
import { addDecimal, compareDecimal } from '../domain/decimal.ts'
import { normalizeTen, validateSanPham } from '../domain/sanPhamRules.ts'
import { assertInvariants } from '../test/invariants.ts'
import { collection, reloadFromStorageForTest, transaction } from './db.ts'
import { BusinessError } from './services/core.ts'
import { SAN_PHAM_COLLECTIONS, updateSanPham } from './services/sanPham.ts'

afterEach(() => resetDemoSession())
const TODAY = todayVN(new Date(), ENV.demoToday)

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.catch((e: unknown) => e)
  expect(err).toBeInstanceOf(ApiError)
  expect(err).toMatchObject({ status, code })
  return err as ApiError
}

const newProduct = (patch: Partial<SanPhamInput> = {}): SanPhamInput => ({
  tenSanPham: 'Nước suối RSMart chai 500ml (thử nghiệm)',
  maVach: null,
  maVachPhu: [],
  maPLU: null,
  maDanhMuc: 'DM_NUOC_SUOI',
  maThuongHieu: 'TH_RSMART_GOOD',
  maDonVi: 'CHAI',
  donViQuyDoi: [
    { maDonVi: 'LOC', heSoQuyDoi: '6', giaBan: 30000, maVach: null },
    { maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 115000, maVach: null },
  ],
  giaBan: 5500,
  giaVonThamKhao: 3800,
  quyCach: 'chai 500ml',
  theoDoiHanSuDung: true,
  deHong: false,
  dieuKienBaoQuan: 'THUONG',
  soNgayCanhBaoHSD: null,
  thueSuatGTGT: null,
  moTa: null,
  dangKinhDoanh: true,
  mucTonToiThieu: '24',
  mucTonToiDa: '240',
  ...patch,
})

const create = (input: SanPhamInput) => apiSend<ItemResponse<SanPhamChiTiet>>('POST', '/san-pham', input)

describe('dữ liệu gốc khớp quy tắc của form', () => {
  it('mọi sản phẩm trong seed qua được validateSanPham (form và check_seed cùng một luật)', async () => {
    const [sp, dm, dv, th, ton, [cfg]] = await Promise.all([
      collection('San_pham'),
      collection('Danh_muc'),
      collection('Don_vi_tinh'),
      collection('Thuong_hieu'),
      collection('Ton_kho'),
      collection('Cau_hinh'),
    ])
    const tonBy = new Map(ton.map((t) => [t.maSKU, t]))
    // Dựng 1 lần cho cả 696 sản phẩm; khi kiểm sản phẩm X thì bỏ qua mục do chính X sở hữu
    const allCodes = new Map(
      sp.flatMap((o) => [o.maVach, ...o.donViQuyDoi.map((d) => d.maVach)].map((c) => [c, o.maSKU] as const)),
    )
    const allNames = new Map(sp.map((o) => [normalizeTen(o.tenSanPham), o.maSKU] as const))
    const allPlu = new Map(sp.filter((o) => o.maPLU).map((o) => [o.maPLU as string, o.maSKU] as const))
    const others = (all: Map<string, string>, self: string) =>
      ({
        has: (k: string) => all.has(k) && all.get(k) !== self,
        get: (k: string) => all.get(k),
      }) as unknown as ReadonlyMap<string, string>
    const danhMuc = new Map(dm.map((d) => [d.maDanhMuc, d]))
    const donVi = new Map(dv.map((d) => [d.maDonVi, d]))
    const thuongHieu = new Set(th.map((t) => t.maThuongHieu))
    for (const s of sp) {
      const errors = validateSanPham(
        { ...s, mucTonToiThieu: null, mucTonToiDa: null },
        {
          danhMuc,
          donVi,
          thuongHieu,
          bienLaiGopToiThieuPhanTram: cfg!.quyTacGiamGia.bienLaiGopToiThieuPhanTram,
          donViLamTronGia: cfg!.quyTacGiamGia.donViLamTronGia,
          giaVonBinhQuan: tonBy.get(s.maSKU)?.giaVonBinhQuan ?? null,
          maVachDaDung: others(allCodes, s.maSKU),
          tenDaDung: others(allNames, s.maSKU),
          pluDaDung: others(allPlu, s.maSKU),
        },
      )
      expect(errors, s.maSKU).toEqual({})
    }
  })
})

describe('POST/PUT /san-pham — thêm, sửa hàng hóa', () => {
  it('thêm hàng có 2 đơn vị quy đổi: cấp mã SP000741, mã vạch nội bộ đúng chuẩn, lịch sử giá, tồn kho rỗng, nhật ký', async () => {
    const res = await create(newProduct())
    const sp = res.data
    expect(sp.maSKU).toBe('SP000741') // Bo_dem SP = 740 trong seed
    expect(sp.maVach).toBe('2000000007410') // đối chiếu hàm ean13() của build_seed.py
    expect(sp.donViQuyDoi.map((d) => [d.maDonVi, d.maVach, d.tenDonVi])).toEqual([
      ['LOC', '2010007410069', 'Lốc'],
      ['THUNG', '2010007410243', 'Thùng'],
    ])
    expect(sp).toMatchObject({
      hanCheDoTuoi: null,
      loaiDuLieu: 'THAT',
      soLuongTon: '0',
      soLuongCoTheBan: '0',
      lo: [],
    })
    expect(sp.tonKho).toMatchObject({ mucTonToiThieu: '24', mucTonToiDa: '240' })
    const [bo, audit] = await Promise.all([collection('Bo_dem'), collection('Audit_log')])
    expect(bo.find((b) => b._id === 'SP')?.giaTri).toBe(741)
    expect(audit.at(-1)).toMatchObject({
      hanhDong: 'TAO_SAN_PHAM',
      maNguoiDung: 'ND001',
      doiTuong: { ma: 'SP000741' },
    })
    const found = await apiGet<ListResponse<SanPhamListItem>>('/san-pham', {
      q: 'nuoc suoi rsmart chai 500ml',
    })
    expect(found.data.map((x) => x.maSKU)).toContain('SP000741')
    await assertInvariants()
  })

  it('hàng trong nhóm Bia tự gắn giới hạn 18 tuổi (Luật 44/2019); hàng KG tự có mã PLU', async () => {
    const bia = await create(
      newProduct({
        tenSanPham: 'Bia thử nghiệm lon 330ml',
        maDanhMuc: 'DM_BIA',
        maDonVi: 'LON',
        donViQuyDoi: [],
        giaBan: 15000,
        giaVonThamKhao: 11000,
      }),
    )
    expect(bia.data.hanCheDoTuoi).toBe(18)
    const kg = await create(
      newProduct({
        tenSanPham: 'Cam thử nghiệm kg',
        maDanhMuc: 'DM_TRAI_CAY',
        maDonVi: 'KG',
        donViQuyDoi: [],
        mucTonToiThieu: '2.5',
        mucTonToiDa: null,
        giaBan: 45000,
        giaVonThamKhao: 30000,
        deHong: true,
        dieuKienBaoQuan: 'MAT',
      }),
    )
    expect(kg.data.maPLU).toBe(kg.data.maSKU.slice(-5))
  })

  it('dữ liệu sai → 400 kèm lỗi theo field, KHÔNG ghi gì (giao dịch nguyên tử)', async () => {
    const before = (await collection('San_pham')).length
    const err = await expectError(
      create(
        newProduct({
          tenSanPham: 'Bia Tiger lon 330ml',
          maDanhMuc: 'DM_DO_UONG',
          giaVonThamKhao: 5400,
          maVach: '8934605001054',
        }),
      ),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    // Giá vốn 5.400 làm giá lẻ 5.500 và cả giá lốc/thùng phá sàn biên 5%
    expect(Object.keys(err.fieldErrors).sort()).toEqual([
      'donViQuyDoi.0.giaBan',
      'donViQuyDoi.1.giaBan',
      'giaBan',
      'maDanhMuc',
      'maVach',
      'tenSanPham',
    ])
    expect((await collection('San_pham')).length).toBe(before)
    expect((await collection('Bo_dem')).find((b) => b._id === 'SP')?.giaTri).toBe(740)
  })

  it('sai kiểu dữ liệu ở biên API → 400 THAM_SO_KHONG_HOP_LE', async () => {
    await expectError(
      apiSend('POST', '/san-pham', { ...newProduct(), giaBan: '5500' }),
      400,
      'THAM_SO_KHONG_HOP_LE',
    )
    await expectError(
      apiSend('POST', '/san-pham', { ...newProduct(), donViQuyDoi: [{ maDonVi: 'LOC' }] }),
      400,
      'THAM_SO_KHONG_HOP_LE',
    )
  })

  it('phân quyền: thủ kho không thêm/sửa được hàng hóa; quản lý thì được', async () => {
    setDemoVaiTro('THU_KHO')
    await expectError(create(newProduct()), 403, 'KHONG_CO_QUYEN')
    setDemoVaiTro('QUAN_LY')
    expect((await create(newProduct())).data.maSKU).toBe('SP000741')
  })

  it('sửa: đổi giá ghi lịch sử giá; xung đột phiên bản → 409; không đổi đơn vị cơ bản khi đã có lô', async () => {
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000580')).data
    const input: SanPhamInput = {
      ...sp,
      maThuongHieu: sp.maThuongHieu,
      donViQuyDoi: sp.donViQuyDoi.map(({ maDonVi, heSoQuyDoi, giaBan, maVach }) => ({
        maDonVi,
        heSoQuyDoi,
        giaBan,
        maVach,
      })),
      giaVonThamKhao: sp.giaVonThamKhao!,
      mucTonToiThieu: '48',
      mucTonToiDa: null,
    }
    const updated = await apiSend<ItemResponse<SanPhamChiTiet>>('PUT', '/san-pham/SP000580', {
      ...input,
      giaBan: sp.giaBan + 500,
      phienBan: sp.ngayCapNhat,
    })
    expect(updated.data.giaBan).toBe(sp.giaBan + 500)
    expect(updated.data.tonKho.mucTonToiThieu).toBe('48')
    const history = await apiGet<
      ListResponse<{ maDonVi: string; giaBan: number; hieuLucDen: string | null }>
    >('/san-pham/SP000580/lich-su-gia')
    const base = history.data.filter((r) => r.maDonVi === sp.maDonVi)
    expect(base.map((r) => [r.giaBan, r.hieuLucDen === null])).toEqual([
      [sp.giaBan + 500, true],
      [sp.giaBan, false],
    ])
    // Phiên bản cũ → 409
    await expectError(
      apiSend('PUT', '/san-pham/SP000580', { ...input, phienBan: sp.ngayCapNhat }),
      409,
      'XUNG_DOT_PHIEN_BAN',
    )
    await expectError(
      apiSend('PUT', '/san-pham/SP000580', {
        ...input,
        giaBan: sp.giaBan + 500,
        maDonVi: 'CHAI',
        phienBan: updated.data.ngayCapNhat,
      }),
      409,
      'KHONG_DOI_DON_VI_CO_BAN',
    )
    await assertInvariants()
  })

  it('đổi giá khi sửa hàng cần quyền GIA_BAN_SUA (kiểm ở lớp dịch vụ)', async () => {
    const sp = (await collection('San_pham')).find((s) => s.maSKU === 'SP000001')!
    const ctx = {
      maCuaHang: 'CH001',
      maNguoiDung: 'ND002',
      can: (q: string) => q !== 'GIA_BAN_SUA',
      now: new Date().toISOString(),
      today: TODAY,
    }
    const err = await transaction(SAN_PHAM_COLLECTIONS, (tx) =>
      updateSanPham(
        tx,
        ctx,
        'SP000001',
        { ...sp, giaBan: sp.giaBan + 100, mucTonToiThieu: null, mucTonToiDa: null },
        sp.ngayCapNhat,
      ),
    ).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(BusinessError)
    expect(err).toMatchObject({ status: 403, code: 'KHONG_CO_QUYEN' })
  })

  it('thay đổi được lưu: tải lại trang (bộ nhớ trống) vẫn còn hàng vừa thêm', async () => {
    await create(newProduct())
    reloadFromStorageForTest()
    expect((await collection('San_pham')).some((s) => s.maSKU === 'SP000741')).toBe(true)
  })
})

describe('PATCH /bang-gia — thiết lập giá hàng loạt', () => {
  it('đổi giá nhiều SKU/đơn vị trong 1 lần; 1 giá sai → không lưu gì', async () => {
    const ok = await apiSend<ItemResponse<{ soThayDoi: number }>>('PATCH', '/bang-gia', {
      thayDoi: [
        { maSKU: 'SP000001', maDonVi: 'GOI', giaBan: 23000 },
        { maSKU: 'SP000580', maDonVi: 'THUNG', giaBan: 280000 },
      ],
      ghiChu: 'Điều chỉnh tháng 11',
    })
    expect(ok.data.soThayDoi).toBe(2)
    const sp1 = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000001')).data
    expect(sp1.giaBan).toBe(23000)

    const err = await expectError(
      apiSend('PATCH', '/bang-gia', {
        thayDoi: [
          { maSKU: 'SP000001', maDonVi: 'GOI', giaBan: 24000 },
          { maSKU: 'SP000002', maDonVi: sp1.maDonVi === 'GOI' ? 'HOP' : 'HOP', giaBan: 100 }, // phá sàn biên
          { maSKU: 'SP000580', maDonVi: 'LON', giaBan: 11000 }, // giá thùng 280.000 > 11.000 × 24? không: 264.000 < 280.000 → sai
        ],
        ghiChu: null,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(Object.keys(err.fieldErrors).sort()).toEqual(['SP000002|HOP', 'SP000580|THUNG'])
    expect((await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000001')).data.giaBan).toBe(23000) // không đổi
    await assertInvariants()
  })

  it('thu ngân không đổi được giá', async () => {
    setDemoVaiTro('THU_NGAN')
    await expectError(
      apiSend('PATCH', '/bang-gia', {
        thayDoi: [{ maSKU: 'SP000001', maDonVi: 'GOI', giaBan: 23000 }],
        ghiChu: null,
      }),
      403,
      'KHONG_CO_QUYEN',
    )
  })
})

describe('GET /lo-hang', () => {
  it('lô hết hạn còn tồn: khớp phép tính độc lập, thứ tự FEFO, tổng giá trị theo giá vốn', async () => {
    const all: LoHangListItem[] = []
    let meta: LoHangListMeta | undefined
    for (let i = 0; ; i += 100) {
      const r = await apiGet<ListResponse<LoHangListItem, LoHangListMeta>>('/lo-hang', {
        hanDung: 'HET_HAN',
        conTon: true,
        pageSize: 100,
        currentItem: i,
      })
      all.push(...r.data)
      meta = r.meta
      if (all.length >= r.meta.total) break
    }
    const lots = await collection('Lo_hang')
    const expected = lots.filter(
      (l) => l.hanSuDung !== null && l.hanSuDung <= TODAY && compareDecimal(l.soLuongTon, '0') > 0,
    )
    expect(all.map((l) => l.maLoHang).sort()).toEqual(expected.map((l) => l.maLoHang).sort())
    expect(all.every((l) => l.hetHan && !l.banDuoc)).toBe(true)
    const hsd = all.map((l) => l.hanSuDung!)
    expect([...hsd].sort()).toEqual(hsd)
    expect(meta?.tongHop.soLo).toBe(expected.length)
    expect(Number.isInteger(meta?.tongHop.giaTriTheoGiaVon)).toBe(true)
  })
})

describe('Kiểm kho', () => {
  const lotsOf = async (sku: string) =>
    (await apiGet<ListResponse<LoHangListItem>>('/lo-hang', { maSKU: sku, conTon: true })).data

  it('phiếu tạm → sửa → cân bằng: chỉ dòng lệch sinh bút toán KIEM_KHO, tồn kho & thẻ kho cập nhật', async () => {
    const lots = await lotsOf('SP000001')
    expect(lots).toHaveLength(2)
    const [a, b] = lots as [LoHangListItem, LoHangListItem]
    const draft = await apiSend<ItemResponse<PhieuKiemKho>>('POST', '/phieu-kiem-kho', {
      chiTiet: [{ maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: a.soLuongTon }],
      ghiChu: 'Kiểm kệ bánh',
      canBang: false,
    })
    expect(draft.data).toMatchObject({
      maPhieuKiemKho: 'KK000001',
      trangThai: 'PHIEU_TAM',
      soDong: 1,
      soDongLech: 0,
    })
    const ledgerBefore = (await collection('The_kho')).length

    const counted = String(Number(b.soLuongTon) - 2)
    const balanced = await apiSend<ItemResponse<PhieuKiemKho>>('PUT', '/phieu-kiem-kho/KK000001', {
      chiTiet: [
        { maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: a.soLuongTon },
        { maSKU: 'SP000001', maLoHang: b.maLoHang, tonThucTe: counted },
      ],
      ghiChu: 'Kiểm kệ bánh',
      canBang: true,
    })
    expect(balanced.data).toMatchObject({
      trangThai: 'DA_CAN_BANG',
      soDong: 2,
      soDongLech: 1,
      tongChenhLechTang: '0',
      tongChenhLechGiam: '2',
      tongGiaTriChenhLech: -30000, // 2 gói × giá vốn BQ 15.000
    })
    const ledger = await collection('The_kho')
    expect(ledger.length).toBe(ledgerBefore + 1)
    expect(ledger.at(-1)).toMatchObject({
      loaiGiaoDich: 'KIEM_KHO',
      maChungTu: 'KK000001',
      soLuongThayDoi: '-2',
      giaTriThayDoi: -30000,
    })
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000001')).data
    expect(sp.soLuongTon).toBe('59')
    await assertInvariants()
    // Đã cân bằng → không sửa/hủy được
    await expectError(apiSend('POST', '/phieu-kiem-kho/KK000001/huy'), 409, 'PHIEU_DA_CHOT')
  })

  it('chặn: số lẻ với đơn vị rời, số âm, chữ, lô không thuộc hàng', async () => {
    const [a] = (await lotsOf('SP000001')) as [LoHangListItem]
    const err = await expectError(
      apiSend('POST', '/phieu-kiem-kho', {
        chiTiet: [
          { maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: '1' },
          { maSKU: 'SP000002', maLoHang: a.maLoHang, tonThucTe: '1' },
        ],
        ghiChu: null,
        canBang: true,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(err.fieldErrors['chiTiet.1.tonThucTe']).toMatch(/không thuộc/)
    for (const bad of ['1.5', '-1', 'abc']) {
      await expectError(
        apiSend('POST', '/phieu-kiem-kho', {
          chiTiet: [{ maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: bad }],
          ghiChu: null,
          canBang: false,
        }),
        400,
        'DU_LIEU_KHONG_HOP_LE',
      )
    }
    expect(await collection('Phieu_kiem_kho')).toHaveLength(0)
  })

  it('DMC-01: phiếu tạm để trống số đếm được; cân bằng khi còn dòng chưa đếm bị chặn', async () => {
    const [a, b] = (await lotsOf('SP000001')) as [LoHangListItem, LoHangListItem]
    const draft = await apiSend<ItemResponse<PhieuKiemKho>>('POST', '/phieu-kiem-kho', {
      chiTiet: [
        { maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: a.soLuongTon },
        { maSKU: 'SP000001', maLoHang: b.maLoHang, tonThucTe: null },
      ],
      ghiChu: null,
      canBang: false,
    })
    expect(draft.data).toMatchObject({ trangThai: 'PHIEU_TAM', soDong: 2, soDongLech: 0 })
    expect(draft.data.chiTiet[1]).toMatchObject({ tonThucTe: null, chenhLech: null, giaTriChenhLech: null })
    const err = await expectError(
      apiSend('PUT', '/phieu-kiem-kho/KK000001', {
        chiTiet: [
          { maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: a.soLuongTon },
          { maSKU: 'SP000001', maLoHang: b.maLoHang, tonThucTe: null },
        ],
        ghiChu: null,
        canBang: true,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(err.fieldErrors['chiTiet.1.tonThucTe']).toMatch(/Chưa đếm/)
    await assertInvariants()
  })

  it('DMC-02: đếm vượt số đã nhập của lô → phần vượt thành lô mới qua phiếu nhập KIEM_KE_THUA (cùng HSD, giá vốn không đổi, không tiền/công nợ)', async () => {
    const lots = await lotsOf('SP000001')
    const a = lots.find((l) => l.soLuongTon === l.soLuongNhap) as LoHangListItem // 49/49 — lô tạo từ tồn đầu kỳ
    const before = (await collection('Ton_kho')).find((t) => t.maSKU === 'SP000001')
    const kk = (
      await apiSend<ItemResponse<PhieuKiemKho>>('POST', '/phieu-kiem-kho', {
        chiTiet: [{ maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: addDecimal(a.soLuongNhap, '3') }],
        ghiChu: null,
        canBang: true,
      })
    ).data
    expect(kk).toMatchObject({
      trangThai: 'DA_CAN_BANG',
      maPhieuNhapThua: 'PN000027',
      tongChenhLechTang: '3',
      chiTiet: [{ chenhLech: '3', maLoHangThua: expect.stringMatching(/^LH\d{6}_\d{4}$/) }],
    })
    const extraLot = kk.chiTiet[0]?.maLoHangThua as string
    const pn = (await apiGet<ItemResponse<PhieuNhap>>('/phieu-nhap/PN000027')).data
    expect(pn).toMatchObject({
      loaiPhieu: 'KIEM_KE_THUA',
      maNhaCungCap: null,
      maPhieuKiemKho: kk.maPhieuKiemKho,
      trangThai: 'HOAN_THANH',
      tongCong: 3 * (before?.giaVonBinhQuan ?? 0),
      daTra: 0,
      conNo: 0,
      chiTiet: [
        { soLuongQuyDoi: '3', donGia: before?.giaVonBinhQuan, hanSuDung: a.hanSuDung, maLoHang: extraLot },
      ],
    })
    const after = (await collection('Ton_kho')).find((t) => t.maSKU === 'SP000001')
    expect(after?.soLuongTon).toBe(addDecimal(before?.soLuongTon ?? '0', '3'))
    expect(after?.giaVonBinhQuan, 'giá vốn BQ không đổi').toBe(before?.giaVonBinhQuan)
    const lot = (await collection('Lo_hang')).find((l) => l.maLoHang === extraLot)
    expect(lot).toMatchObject({
      soLuongNhap: '3',
      soLuongTon: '3',
      maChungTuNhap: 'PN000027',
      hanSuDung: a.hanSuDung,
    })
    // Lô được đếm đã tồn = nhập → không có bút toán; lô mới 1 bút toán KIEM_KHO (cột "Kiểm kho" của xuất nhập tồn)
    const entries = (await collection('The_kho')).filter(
      (e) => e.maChungTu === 'PN000027' || e.maChungTu === kk.maPhieuKiemKho,
    )
    expect(entries).toMatchObject([
      { loaiGiaoDich: 'KIEM_KHO', maChungTu: 'PN000027', maLoHang: extraLot, soLuongThayDoi: '3' },
    ])
    expect((await collection('So_quy')).some((q) => q.maChungTuLienQuan === 'PN000027')).toBe(false)
    await assertInvariants()
  })

  it('hủy phiếu tạm; thu ngân không có quyền kiểm kho', async () => {
    const [a] = (await lotsOf('SP000001')) as [LoHangListItem]
    await apiSend('POST', '/phieu-kiem-kho', {
      chiTiet: [{ maSKU: 'SP000001', maLoHang: a.maLoHang, tonThucTe: '0' }],
      ghiChu: null,
      canBang: false,
    })
    const cancelled = await apiSend<ItemResponse<{ trangThai: string }>>(
      'POST',
      '/phieu-kiem-kho/KK000001/huy',
    )
    expect(cancelled.data.trangThai).toBe('DA_HUY')
    expect((await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000001')).data.soLuongTon).toBe('61')
    setDemoVaiTro('THU_NGAN')
    await expectError(apiGet('/phieu-kiem-kho'), 403, 'KHONG_CO_QUYEN')
  })
})

describe('Xuất hủy', () => {
  it('hủy toàn bộ lô hết hạn của SP000003: tồn về 0, thẻ kho XUAT_HUY, giá trị theo giá vốn BQ', async () => {
    const lots = (await apiGet<ListResponse<LoHangListItem>>('/lo-hang', { maSKU: 'SP000003', conTon: true }))
      .data
    expect(lots.every((l) => l.hetHan)).toBe(true)
    const res = await apiSend<ItemResponse<PhieuXuatHuy>>('POST', '/phieu-xuat-huy', {
      lyDo: 'HET_HAN',
      chiTiet: lots.map((l) => ({ maSKU: l.maSKU, maLoHang: l.maLoHang, soLuongQuyDoi: l.soLuongTon })),
      ghiChu: null,
      hoanThanh: true,
    })
    expect(res.data).toMatchObject({
      maPhieuXuatHuy: 'XH000001',
      trangThai: 'HOAN_THANH',
      lyDo: 'HET_HAN',
      soDong: 2,
      tongGiaTri: 53 * 32000,
    })
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000003')).data
    expect(sp).toMatchObject({ soLuongTon: '0', soLuongHetHan: '0', soLoHetHanConTon: 0 })
    const entries = (await collection('The_kho')).filter((e) => e.maChungTu === 'XH000001')
    expect(entries.map((e) => e.loaiGiaoDich)).toEqual(['XUAT_HUY', 'XUAT_HUY'])
    await assertInvariants()
  })

  it('lý do "Hết hạn" chỉ nhận lô đã hết hạn; không hủy quá tồn lô; lý do "Khác" cần ghi chú', async () => {
    const [lot] = (
      await apiGet<ListResponse<LoHangListItem>>('/lo-hang', { maSKU: 'SP000041', conTon: true })
    ).data as [LoHangListItem]
    const body = (patch: object) => ({
      lyDo: 'HET_HAN',
      chiTiet: [{ maSKU: 'SP000041', maLoHang: lot.maLoHang, soLuongQuyDoi: '1' }],
      ghiChu: null,
      hoanThanh: true,
      ...patch,
    })
    const e1 = await expectError(apiSend('POST', '/phieu-xuat-huy', body({})), 400, 'DU_LIEU_KHONG_HOP_LE')
    expect(e1.fieldErrors['chiTiet.0.soLuongQuyDoi']).toMatch(/chưa hết hạn/)
    const e2 = await expectError(
      apiSend(
        'POST',
        '/phieu-xuat-huy',
        body({ lyDo: 'HONG', chiTiet: [{ maSKU: 'SP000041', maLoHang: lot.maLoHang, soLuongQuyDoi: '73' }] }),
      ),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(e2.fieldErrors['chiTiet.0.soLuongQuyDoi']).toMatch(/chỉ còn 72/)
    const e3 = await expectError(
      apiSend('POST', '/phieu-xuat-huy', body({ lyDo: 'KHAC' })),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    expect(e3.fieldErrors.ghiChu).toBeDefined()
    expect(await collection('Phieu_xuat_huy')).toHaveLength(0)
  })

  it('hủy hết hàng còn bán được (hàng hỏng) → mở sự kiện hết hàng HET_HANG cho AI-01', async () => {
    const [lot] = (
      await apiGet<ListResponse<LoHangListItem>>('/lo-hang', { maSKU: 'SP000067', conTon: true })
    ).data as [LoHangListItem]
    const draft = await apiSend<ItemResponse<PhieuXuatHuy>>('POST', '/phieu-xuat-huy', {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000067', maLoHang: lot.maLoHang, soLuongQuyDoi: lot.soLuongTon }],
      ghiChu: 'Móp méo khi vận chuyển',
      hoanThanh: false,
    })
    expect(draft.data.trangThai).toBe('PHIEU_TAM')
    expect((await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000067')).data.soLuongTon).toBe('13') // phiếu tạm chưa trừ kho
    await apiSend('PUT', `/phieu-xuat-huy/${draft.data.maPhieuXuatHuy}`, {
      lyDo: 'HONG',
      chiTiet: [{ maSKU: 'SP000067', maLoHang: lot.maLoHang, soLuongQuyDoi: lot.soLuongTon }],
      ghiChu: 'Móp méo khi vận chuyển',
      hoanThanh: true,
    })
    const events = (await collection('Su_kien_het_hang')).filter(
      (e) => e.maSKU === 'SP000067' && e.ketThuc === null,
    )
    expect(events).toHaveLength(1)
    expect(events[0]?.nguyenNhan).toBe('HET_HANG')
    const list = await apiGet<ListResponse<SanPhamListItem, SanPhamListMeta>>('/san-pham', { q: 'SP000067' })
    expect(list.data[0]?.soLuongCoTheBan).toBe('0')
    await assertInvariants()
  })
})

describe('Lọc định mức tồn', () => {
  it('đặt định mức tối thiểu cao hơn tồn → xuất hiện trong "Dưới định mức"', async () => {
    const sp = (await apiGet<ItemResponse<SanPhamChiTiet>>('/san-pham/SP000041')).data
    await apiSend('PUT', '/san-pham/SP000041', {
      ...sp,
      donViQuyDoi: sp.donViQuyDoi.map(({ maDonVi, heSoQuyDoi, giaBan, maVach }) => ({
        maDonVi,
        heSoQuyDoi,
        giaBan,
        maVach,
      })),
      giaVonThamKhao: sp.giaVonThamKhao,
      mucTonToiThieu: '100',
      mucTonToiDa: '200',
      phienBan: sp.ngayCapNhat,
    })
    const under = await apiGet<ListResponse<SanPhamListItem>>('/san-pham', {
      tonKho: 'DUOI_DINH_MUC',
      pageSize: 100,
    })
    expect(under.data.map((x) => x.maSKU)).toEqual(['SP000041'])
    expect(
      (await apiGet<ListResponse<SanPhamListItem>>('/san-pham', { tonKho: 'VUOT_DINH_MUC' })).meta.total,
    ).toBe(0)
  })
})
