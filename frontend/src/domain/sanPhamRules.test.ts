import { describe, expect, it } from 'vitest'
import {
  type SanPhamInput,
  type SanPhamRuleContext,
  priceNotAboveRetail,
  validateSanPham,
} from './sanPhamRules.ts'

const ctx: SanPhamRuleContext = {
  danhMuc: new Map([
    ['DM_DO_UONG', { laDanhMucLa: false }],
    ['DM_NUOC_NGOT', { laDanhMucLa: true }],
    ['DM_RAU', { laDanhMucLa: true }],
  ]),
  donVi: new Map([
    ['LON', { choPhepSoLe: false, soChuSoThapPhan: 0 }],
    ['THUNG', { choPhepSoLe: false, soChuSoThapPhan: 0 }],
    ['LOC', { choPhepSoLe: false, soChuSoThapPhan: 0 }],
    ['KG', { choPhepSoLe: true, soChuSoThapPhan: 3 }],
  ]),
  thuongHieu: new Set(['TH_COCA']),
  bienLaiGopToiThieuPhanTram: 5,
  donViLamTronGia: 100,
  giaVonBinhQuan: null,
  maVachDaDung: new Map([['2010005800244', 'SP000580']]),
  tenDaDung: new Map([['coca cola lon 330ml', 'SP000580']]),
  pluDaDung: new Map([['00123', 'SP000123']]),
}

const valid: SanPhamInput = {
  tenSanPham: 'Nước ngọt RSMart lon 330ml',
  maVach: null,
  maVachPhu: ['8934605001051'],
  maPLU: null,
  maDanhMuc: 'DM_NUOC_NGOT',
  maThuongHieu: null,
  maDonVi: 'LON',
  donViQuyDoi: [
    { maDonVi: 'LOC', heSoQuyDoi: '6', giaBan: 60000, maVach: null },
    { maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 228000, maVach: null },
  ],
  giaBan: 10000,
  giaVonThamKhao: 8000,
  quyCach: 'lon 330ml',
  theoDoiHanSuDung: true,
  deHong: false,
  dieuKienBaoQuan: 'THUONG',
  soNgayCanhBaoHSD: null,
  thueSuatGTGT: null,
  moTa: null,
  dangKinhDoanh: true,
  mucTonToiThieu: '24',
  mucTonToiDa: '240',
}

const errors = (patch: Partial<SanPhamInput>, c: Partial<SanPhamRuleContext> = {}) =>
  validateSanPham({ ...valid, ...patch }, { ...ctx, ...c })

describe('quy tắc hàng hóa', () => {
  it('dữ liệu hợp lệ (2 đơn vị quy đổi, mã vạch tự sinh) → không lỗi', () => {
    expect(validateSanPham(valid, ctx)).toEqual({})
  })

  it('tên: độ dài và trùng tên (không phân biệt hoa thường, khoảng trắng)', () => {
    expect(errors({ tenSanPham: 'ab' }).tenSanPham).toMatch(/3 đến 200/)
    expect(errors({ tenSanPham: '  Coca  COLA lon 330ml ' }).tenSanPham).toBe('Tên đã dùng cho SP000580')
  })

  it('nhóm hàng phải là nhóm lá; thương hiệu & đơn vị phải tồn tại', () => {
    expect(errors({ maDanhMuc: 'DM_DO_UONG' }).maDanhMuc).toMatch(/nhóm lá/)
    expect(errors({ maDanhMuc: 'DM_KHONG' }).maDanhMuc).toBe('Chọn nhóm hàng')
    expect(errors({ maThuongHieu: 'TH_KHONG' }).maThuongHieu).toBeDefined()
    expect(errors({ maThuongHieu: 'TH_COCA' }).maThuongHieu).toBeUndefined()
    expect(errors({ maDonVi: 'HOP' }).maDonVi).toBeDefined()
  })

  it('giá: ≥ 100, bội 100, biên ≥ sàn so với max(giá vốn tham khảo, giá vốn bình quân)', () => {
    expect(errors({ giaBan: 50 }).giaBan).toMatch(/≥ 100/)
    expect(errors({ giaBan: 10050 }).giaBan).toMatch(/bội số của 100/)
    expect(errors({ giaVonThamKhao: 9600 }).giaBan).toBe('Biên lãi gộp dưới 5% — giá tối thiểu 10.200 ₫')
    expect(errors({}, { giaVonBinhQuan: 9600 }).giaBan).toMatch(/Biên lãi gộp dưới 5%/) // vốn thực tế cao hơn vốn tham khảo
    expect(errors({ giaVonThamKhao: -1 }).giaVonThamKhao).toBeDefined()
  })

  it('đơn vị quy đổi: không trùng, hệ số > 1 và nguyên với đơn vị rời, giá ≤ lẻ × hệ số, đạt sàn biên', () => {
    const q = (patch: Partial<SanPhamInput['donViQuyDoi'][number]>) => ({
      donViQuyDoi: [{ maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 228000, maVach: null, ...patch }],
    })
    expect(errors(q({ maDonVi: 'LON' }))['donViQuyDoi.0.maDonVi']).toBe('Trùng đơn vị cơ bản')
    expect(
      errors({ donViQuyDoi: [...q({}).donViQuyDoi, ...q({}).donViQuyDoi] })['donViQuyDoi.1.maDonVi'],
    ).toBe('Đơn vị bị lặp')
    expect(errors(q({ heSoQuyDoi: '1' }))['donViQuyDoi.0.heSoQuyDoi']).toBe('Hệ số quy đổi phải > 1')
    expect(errors(q({ heSoQuyDoi: '2.5' }))['donViQuyDoi.0.heSoQuyDoi']).toMatch(/số nguyên/)
    expect(errors(q({ giaBan: 250000 }))['donViQuyDoi.0.giaBan']).toBe('Không được cao hơn giá lẻ × hệ số')
    expect(errors(q({ giaBan: 200000 }))['donViQuyDoi.0.giaBan']).toMatch(/Biên dưới 5% — tối thiểu 202.200/)
  })

  it('mã vạch: EAN-13 đúng số kiểm tra, duy nhất toàn hệ thống và trong chính sản phẩm', () => {
    expect(errors({ maVach: '8934605001054' }).maVach).toMatch(/số kiểm tra/)
    expect(errors({ maVach: '2010005800244' }).maVach).toBe('Mã vạch đã dùng cho SP000580')
    expect(errors({ maVach: '8934605001051' })['maVachPhu.0']).toBe('Trùng với mã vạch chính')
    expect(errors({ maVachPhu: ['123'] })['maVachPhu.0']).toBeDefined()
    expect(
      errors({
        donViQuyDoi: [{ maDonVi: 'THUNG', heSoQuyDoi: '24', giaBan: 228000, maVach: '2010005800244' }],
      })['donViQuyDoi.0.maVach'],
    ).toBe('Mã vạch đã dùng cho SP000580')
  })

  it('mã PLU chỉ cho hàng KG, đúng 5 số, không trùng', () => {
    expect(errors({ maPLU: '00999' }).maPLU).toMatch(/chỉ dành cho hàng bán theo KG/)
    const kg = {
      maDonVi: 'KG',
      donViQuyDoi: [],
      mucTonToiThieu: '1.5',
      mucTonToiDa: null,
      maDanhMuc: 'DM_RAU',
    }
    expect(errors({ ...kg, maPLU: '00999' })).toEqual({})
    expect(errors({ ...kg, maPLU: '123' }).maPLU).toMatch(/5 chữ số/)
    expect(errors({ ...kg, maPLU: '00123' }).maPLU).toBe('Mã PLU đã dùng cho SP000123')
    expect(errors({ ...kg, mucTonToiThieu: '1.2345' }).mucTonToiThieu).toBeDefined()
  })

  it('hạn dùng & bảo quản: dễ hỏng ⇒ theo dõi HSD; bảo quản mát ⇒ dễ hỏng; số ngày cảnh báo 1–365', () => {
    expect(errors({ deHong: true, theoDoiHanSuDung: false }).theoDoiHanSuDung).toBeDefined()
    expect(errors({ dieuKienBaoQuan: 'MAT' }).deHong).toBeDefined()
    expect(errors({ dieuKienBaoQuan: 'MAT', deHong: true })).toEqual({})
    expect(errors({ soNgayCanhBaoHSD: 0 }).soNgayCanhBaoHSD).toBeDefined()
    expect(errors({ soNgayCanhBaoHSD: 3 })).toEqual({})
    expect(errors({ soNgayCanhBaoHSD: 3, theoDoiHanSuDung: false }).soNgayCanhBaoHSD).toMatch(/Chỉ đặt/)
  })

  it('định mức tồn: ≥ 0, đúng quy tắc đơn vị, tối đa ≥ tối thiểu', () => {
    expect(errors({ mucTonToiThieu: '-1' }).mucTonToiThieu).toBeDefined()
    expect(errors({ mucTonToiThieu: '2.5' }).mucTonToiThieu).toBeDefined() // lon không cho số lẻ
    expect(errors({ mucTonToiThieu: '300' }).mucTonToiDa).toMatch(/≥ tối thiểu/)
    expect(errors({ mucTonToiThieu: null, mucTonToiDa: null })).toEqual({})
  })

  it('giá đơn vị quy đổi ≤ giá lẻ × hệ số (chính xác với hệ số thập phân)', () => {
    expect(priceNotAboveRetail(240000, 10000, '24')).toBe(true)
    expect(priceNotAboveRetail(240100, 10000, '24')).toBe(false)
    expect(priceNotAboveRetail(25000, 10000, '2.5')).toBe(true)
    expect(priceNotAboveRetail(25100, 10000, '2.5')).toBe(false)
    expect(priceNotAboveRetail(1, 1, 'x')).toBe(false)
  })
})
