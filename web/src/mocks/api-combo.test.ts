/**
 * Hàng combo (DMC-27, chủ dự án chốt 19/11/2026): khai báo (2–20 thành phần, giá vốn tự tính, hạn chế tuổi theo thành
 * phần), có thể bán = số bộ ghép được, bán trừ kho từng thành phần FEFO + doanh thu phân bổ, trả nguyên bộ về đúng lô,
 * hủy hóa đơn, đặt combo giữ chỗ thành phần, thành phần ngừng kinh doanh → combo ngừng bán, không nhập / NCC cho combo.
 * Sau mỗi thao tác kiểm toàn bộ bất biến; mọi document kiểm theo schema.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, apiGet, apiSend } from '../api/client.ts'
import type { CaLamViec, HoaDon, ItemResponse, SanPhamChiTiet, TraHang } from '../api/types.ts'
import { resetDemoSession } from '../auth/demoSession.ts'
import { lineAmount } from '../domain/money.ts'
import type { SanPhamInput } from '../domain/sanPhamRules.ts'
import { assertInvariants } from '../test/invariants.ts'
import { collection } from './db.ts'

afterEach(() => resetDemoSession())

const BIA = 'SP000718' // Bia Sài Gòn Lager lon 330ml
const BANH = 'SP000001' // Bánh La Gustosa (gói, theo dõi HSD)
const TRA = 'SP000351' // Trà bí đao Wonderfarm lon 310ml (còn hàng trong dữ liệu demo; bia demo đang hết)
const COMBO_BAN = {
  tenSanPham: 'Combo 2 trà bí đao + 1 bánh (thử)',
  thanhPhanCombo: [
    { maSKU: TRA, soLuong: '2' },
    { maSKU: BANH, soLuong: '1' },
  ],
}
let seq = 0
const key = () => `combo-${Date.now()}-${++seq}`

async function loi(p: Promise<unknown>, status: number, code: string): Promise<ApiError> {
  const e = await p.catch((x: unknown) => x)
  expect(e).toBeInstanceOf(ApiError)
  expect(e).toMatchObject({ status, code })
  return e as ApiError
}

const sp = (ma: string) => apiGet<ItemResponse<SanPhamChiTiet>>(`/san-pham/${ma}`).then((r) => r.data)
const comboInput = (patch: Partial<SanPhamInput> = {}): SanPhamInput => ({
  tenSanPham: 'Combo nhậu 2 bia + 1 bánh (thử)',
  maVach: null,
  maVachPhu: [],
  maPLU: null,
  maDanhMuc: 'DM_SNACK',
  maThuongHieu: null,
  maDonVi: 'BO_SP',
  donViQuyDoi: [],
  giaBan: 45_000,
  giaVonThamKhao: 0,
  quyCach: null,
  theoDoiHanSuDung: false,
  deHong: false,
  dieuKienBaoQuan: 'THUONG',
  soNgayCanhBaoHSD: null,
  thueSuatGTGT: null,
  moTa: null,
  dangKinhDoanh: true,
  mucTonToiThieu: null,
  mucTonToiDa: null,
  thanhPhanCombo: [
    { maSKU: BIA, soLuong: '2' },
    { maSKU: BANH, soLuong: '1' },
  ],
  ...patch,
})
const taoCombo = (patch: Partial<SanPhamInput> = {}) =>
  apiSend<ItemResponse<SanPhamChiTiet>>('POST', '/san-pham', comboInput(patch)).then((r) => r.data)
const moCa = () =>
  apiSend<ItemResponse<CaLamViec>>('POST', '/ca-lam-viec', { tienDauCa: 0, ghiChu: null }).then((r) => r.data)
const ban = (maSKU: string, soLuong: string, donGia: number, extra: object = {}) =>
  apiSend<ItemResponse<HoaDon>>('POST', '/hoa-don', {
    idempotencyKey: key(),
    chiTiet: [
      {
        maSKU,
        maDonVi: maSKU === BIA || maSKU === TRA ? 'LON' : 'BO_SP',
        soLuong,
        donGia,
        giamGiaDong: 0,
        lo: null,
      },
    ],
    giamGiaHoaDon: 0,
    thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: lineAmount(soLuong, donGia), maGiaoDich: null }],
    tienKhachDua: null,
    xacNhanDoTuoi: true,
    ghiChu: null,
    maKhachHang: null,
    ...extra,
  }).then((r) => r.data)

describe('Khai báo combo', () => {
  it('giá vốn tự tính từ thành phần, hạn chế 18 tuổi theo bia, có thể bán = số bộ ghép được', async () => {
    const [bia, banh] = await Promise.all([sp(BIA), sp(BANH)])
    const c = await taoCombo()
    expect(c.loaiHang).toBe('COMBO')
    expect(c.thanhPhanCombo).toEqual([
      { maSKU: BIA, soLuong: '2' },
      { maSKU: BANH, soLuong: '1' },
    ])
    expect(c.giaVonThamKhao).toBe(2 * (bia.giaVonKiemSanBien ?? 0) + (banh.giaVonKiemSanBien ?? 0))
    expect(c.hanCheDoTuoi).toBe(18)
    const boBia = Math.floor(Number(bia.soLuongCoTheBan) / 2)
    expect(c.soLuongCoTheBan).toBe(String(Math.min(boBia, Math.floor(Number(banh.soLuongCoTheBan)))))
    expect(c.thanhPhanComboChiTiet?.map((p) => p.tenSanPham)).toEqual([bia.tenSanPham, banh.tenSanPham])
    expect(c.lo).toEqual([])
    expect(c.canhBaoCombo).toBeNull()
  })

  it('kiểm tra: 1 thành phần, thành phần là combo, lặp, đơn vị quy đổi, theo dõi HSD, đơn vị lẻ; hàng thường không đổi thành combo', async () => {
    await loi(taoCombo({ thanhPhanCombo: [{ maSKU: BIA, soLuong: '2' }] }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(
      taoCombo({
        thanhPhanCombo: [
          { maSKU: BIA, soLuong: '1' },
          { maSKU: BIA, soLuong: '1' },
        ],
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await loi(
      taoCombo({
        thanhPhanCombo: [
          { maSKU: BIA, soLuong: '1.5' },
          { maSKU: BANH, soLuong: '1' },
        ],
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    await loi(taoCombo({ theoDoiHanSuDung: true }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(taoCombo({ maDonVi: 'KG' }), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(
      taoCombo({ donViQuyDoi: [{ maDonVi: 'THUNG', heSoQuyDoi: '6', giaBan: 250_000, maVach: null }] }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    const c = await taoCombo()
    await loi(
      taoCombo({
        tenSanPham: 'Combo lồng combo',
        thanhPhanCombo: [
          { maSKU: c.maSKU, soLuong: '1' },
          { maSKU: BANH, soLuong: '1' },
        ],
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
    // Giá dưới sàn biên so với giá vốn thành phần
    await loi(taoCombo({ tenSanPham: 'Combo lỗ', giaBan: 1_000 }), 400, 'DU_LIEU_KHONG_HOP_LE')
    const banh = await sp(BANH)
    await loi(
      apiSend('PUT', `/san-pham/${BANH}`, {
        ...comboInput(),
        tenSanPham: banh.tenSanPham,
        phienBan: banh.ngayCapNhat,
      }),
      409,
      'KHONG_DOI_LOAI_HANG',
    )
  })
})

describe('Bán, trả, hủy combo', () => {
  it('bán trừ kho từng thành phần FEFO, doanh thu phân bổ; trả 1 bộ về đúng lô; hủy hóa đơn trả hết', async () => {
    await moCa()
    const c = await taoCombo(COMBO_BAN)
    const [bia0, banh0] = await Promise.all([sp(TRA), sp(BANH)])
    await loi(
      ban(c.maSKU, '1', 45_000, {
        chiTiet: [
          {
            maSKU: c.maSKU,
            maDonVi: 'BO_SP',
            soLuong: '1',
            donGia: 45_000,
            giamGiaDong: 0,
            lo: [{ maLoHang: 'LH202610_0001', soLuongQuyDoi: '1' }],
          },
        ],
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    ) // combo không chọn lô tay
    const hd = await ban(c.maSKU, '2', 45_000)
    const rec = (await collection('Hoa_don')).find((h) => h.maHoaDon === hd.maHoaDon)
    const line = rec?.chiTiet[0]
    expect(line?.lo).toEqual([])
    expect(line?.thanhPhan?.map((p) => [p.maSKU, p.soLuongQuyDoi, p.dinhMuc])).toEqual([
      [TRA, '4', '2'],
      [BANH, '2', '1'],
    ])
    expect(line?.thanhPhan?.reduce((s, p) => s + p.doanhThuPhanBo, 0)).toBe(90_000)
    expect((await sp(TRA)).soLuongTon).toBe(String(Number(bia0.soLuongTon) - 4))
    expect((await sp(BANH)).soLuongTon).toBe(String(Number(banh0.soLuongTon) - 2))
    const theKho = (await collection('The_kho')).filter((e) => e.maChungTu === hd.maHoaDon)
    expect(new Set(theKho.map((e) => e.maSKU))).toEqual(new Set([TRA, BANH]))
    await assertInvariants()

    const th = (
      await apiSend<ItemResponse<TraHang>>('POST', '/tra-hang', {
        idempotencyKey: key(),
        maHoaDonGoc: hd.maHoaDon,
        chiTiet: [{ dong: 1, soLuong: '1', nhapLaiKho: true }],
        phuongThucHoan: 'TIEN_MAT',
        ghiChu: null,
      })
    ).data
    expect(th.tongTienHoan).toBe(45_000)
    const thRec = (await collection('Tra_hang')).find((t) => t.maTraHang === th.maTraHang)
    expect(thRec?.chiTiet[0]?.thanhPhan?.map((p) => [p.maSKU, p.soLuongQuyDoi])).toEqual([
      [TRA, '2'],
      [BANH, '1'],
    ])
    expect((await sp(TRA)).soLuongTon).toBe(String(Number(bia0.soLuongTon) - 2))
    await assertInvariants()

    const hd2 = await ban(c.maSKU, '1', 45_000)
    await apiSend('POST', `/hoa-don/${hd2.maHoaDon}/huy`, { lyDo: 'Thử hủy' })
    expect((await sp(TRA)).soLuongTon).toBe(String(Number(bia0.soLuongTon) - 2))
    await assertInvariants()
  })

  it('thành phần ngừng kinh doanh → combo có thể bán 0, cảnh báo, không bán được; không nhập hàng / NCC cho combo', async () => {
    await moCa()
    const c = await taoCombo(COMBO_BAN)
    const banh = await sp(BANH)
    await apiSend('PUT', `/san-pham/${BANH}`, {
      ...banh,
      maThuongHieu: banh.maThuongHieu,
      donViQuyDoi: banh.donViQuyDoi.map(({ maDonVi, heSoQuyDoi, giaBan, maVach }) => ({
        maDonVi,
        heSoQuyDoi,
        giaBan,
        maVach,
      })),
      giaVonThamKhao: banh.giaVonThamKhao!,
      mucTonToiThieu: null,
      mucTonToiDa: null,
      dangKinhDoanh: false,
      phienBan: banh.ngayCapNhat,
    })
    const sau = await sp(c.maSKU)
    expect(sau.soLuongCoTheBan).toBe('0')
    expect(sau.canhBaoCombo).toContain(banh.tenSanPham)
    await loi(ban(c.maSKU, '1', 45_000), 400, 'DU_LIEU_KHONG_HOP_LE')
    await loi(
      apiSend('PUT', '/nha-cung-cap/NCC001/san-pham', {
        maSKU: c.maSKU,
        maDonViNhap: 'BO_SP',
        giaNhapGanNhat: null,
        moq: null,
        quyCachDongGoi: null,
        leadTimeNgay: null,
        nguonLeadTime: 'UNKNOWN',
        lichGiao: null,
        laNhaCungCapChinh: false,
      }),
      400,
      'DU_LIEU_KHONG_HOP_LE',
    )
  })
})

describe('Đặt combo', () => {
  it('giữ chỗ từng thành phần; bán lẻ thành phần bị chặn phần đang giữ; lấy hàng trừ kho thành phần', async () => {
    await moCa()
    const c = await taoCombo(COMBO_BAN)
    const d = (
      await apiSend<ItemResponse<{ maDatHang: string; chiTiet: Array<{ soLuong: string }> }>>(
        'POST',
        '/dat-hang',
        {
          idempotencyKey: key(),
          maKhachHang: 'KH000001',
          chiTiet: [{ maSKU: c.maSKU, maDonVi: 'BO_SP', soLuong: '2', giamGiaDong: 0 }],
          tienCoc: 0,
          phuongThucCoc: null,
          ngayHenGiao: null,
          ghiChu: null,
        },
      )
    ).data
    const ton = await collection('Ton_kho')
    expect(ton.find((t) => t.maSKU === TRA)?.soLuongDaGiuCho).toBe('4')
    expect(ton.find((t) => t.maSKU === BANH)?.soLuongDaGiuCho).toBe('2')
    await assertInvariants()
    const hd = await ban(c.maSKU, '2', 45_000, { maDatHang: d.maDatHang, maKhachHang: 'KH000001' })
    expect(hd.maDatHang).toBe(d.maDatHang)
    const sau = await collection('Ton_kho')
    expect(sau.find((t) => t.maSKU === TRA)?.soLuongDaGiuCho).toBe('0')
    await assertInvariants()
  })
})
