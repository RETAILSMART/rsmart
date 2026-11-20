/**
 * Bất biến dữ liệu kiểm trên TOÀN BỘ dữ liệu demo hiện tại (dùng trong test sau mỗi thao tác ghi):
 * B-03 Ton_kho = Σ Lo_hang = Σ The_kho · B-04 0 ≤ tồn lô ≤ nhập · B-13 tonSauGiaoDich lũy kế, thuTu & idempotencyKey duy nhất ·
 * B-08 đúng 1 giá hiệu lực/đơn vị = giá hiện tại · B-09 ≤ 1 sự kiện hết hàng đang mở/SKU ·
 * B-12 số học hóa đơn, phân bổ giảm giá, Σ lô = SL quy đổi · sổ quỹ khớp thanh toán · tiền mặt trong ca khớp chứng từ ·
 * (UI-3) số học phiếu nhập, lô ↔ phiếu nhập, công nợ NCC = sổ công nợ, hàng chờ nhập = phần còn lại của đơn đã gửi,
 * tổng chi tiêu khách = hóa đơn − trả hàng, lượt dùng KM = số hóa đơn dùng KM.
 * (Schema v2) phiếu nhập kiểm kê thừa, số đếm null ⇔ chưa đếm, cờ hàng tặng, chênh lệch kết ca gắn mã ca.
 */
import { expect } from 'vitest'
import {
  addDecimal,
  compareDecimal,
  mulDecimal,
  normalizeDecimal,
  subDecimal,
  sumDecimal,
} from '../domain/decimal.ts'
import { lineAmount } from '../domain/money.ts'
import { collection } from '../nghiep-vu/db.ts'

export async function assertInvariants() {
  const [ton, lots, ledger, sp, prices, events, hoaDon, traHang, soQuy, caList, datHang] = await Promise.all([
    collection('Ton_kho'),
    collection('Lo_hang'),
    collection('The_kho'),
    collection('San_pham'),
    collection('Lich_su_gia'),
    collection('Su_kien_het_hang'),
    collection('Hoa_don'),
    collection('Tra_hang'),
    collection('So_quy'),
    collection('Ca_lam_viec'),
    collection('Dat_hang'),
  ])
  for (const t of ton) {
    const myLots = lots.filter((l) => l.maSKU === t.maSKU)
    expect(sumDecimal(myLots.map((l) => l.soLuongTon)), `Σ lô ${t.maSKU}`).toBe(t.soLuongTon)
    const entries = ledger.filter((e) => e.maSKU === t.maSKU).sort((a, b) => a.thuTu - b.thuTu)
    let running = '0'
    for (const e of entries) {
      running = addDecimal(running, e.soLuongThayDoi)
      expect(e.tonSauGiaoDich, `tonSauGiaoDich ${t.maSKU} #${e.thuTu}`).toBe(running)
    }
    expect(running, `Σ thẻ kho ${t.maSKU}`).toBe(t.soLuongTon)
  }
  for (const l of lots) {
    expect(
      compareDecimal(l.soLuongTon, '0') >= 0 && compareDecimal(l.soLuongTon, l.soLuongNhap) <= 0,
      l.maLoHang,
    ).toBe(true)
  }
  const thuTu = ledger.map((e) => e.thuTu)
  expect(new Set(thuTu).size).toBe(thuTu.length)
  expect(new Set(ledger.map((e) => e.idempotencyKey)).size).toBe(ledger.length)
  const uniq = ledger.map((e) => `${e.maChungTu}|${e.maSKU}|${e.maLoHang}|${e.loaiGiaoDich}`)
  expect(new Set(uniq).size, 'unique index The_kho').toBe(uniq.length)
  for (const s of sp) {
    const open = prices.filter((r) => r.maSKU === s.maSKU && r.hieuLucDen === null)
    const expected = new Map([
      [s.maDonVi, s.giaBan],
      ...s.donViQuyDoi.map((d) => [d.maDonVi, d.giaBan] as const),
    ])
    expect(new Map(open.map((r) => [r.maDonVi, r.giaBan])), `giá hiệu lực ${s.maSKU}`).toEqual(expected)
  }
  const openEvents = events.filter((e) => e.ketThuc === null).map((e) => e.maSKU)
  expect(new Set(openEvents).size).toBe(openEvents.length)

  // ---- Hóa đơn (B-12)
  for (const h of hoaDon) {
    let tong = 0
    for (const l of h.chiTiet) {
      const km = l.khuyenMai.reduce((s, k) => s + k.soTienGiam, 0)
      expect(l.thanhTien, `${h.maHoaDon} dòng ${l.dong}`).toBe(
        lineAmount(l.soLuong, l.donGia) - l.giamGiaDong - km,
      )
      expect(l.soLuongQuyDoi).toBe(mulDecimal(l.soLuong, l.heSoQuyDoi))
      if (l.thanhPhan) {
        // DMC-27: dòng combo — không lô riêng; mỗi thành phần Σ lô = SL thành phần = SL combo × định mức
        expect(l.lo, `${h.maHoaDon} dòng combo ${l.dong} không có lô riêng`).toEqual([])
        for (const p of l.thanhPhan) {
          expect(
            sumDecimal(p.lo.map((x) => x.soLuongQuyDoi)),
            `${h.maHoaDon} combo ${l.dong} ${p.maSKU}`,
          ).toBe(p.soLuongQuyDoi)
          expect(p.soLuongQuyDoi).toBe(mulDecimal(l.soLuongQuyDoi, p.dinhMuc))
        }
        expect(
          l.thanhPhan.reduce((s, p) => s + p.doanhThuPhanBo, 0),
          `${h.maHoaDon} combo ${l.dong} doanh thu phân bổ`,
        ).toBe(l.thanhTien - l.giamGiaHoaDonPhanBo)
      } else
        expect(sumDecimal(l.lo.map((x) => x.soLuongQuyDoi)), `${h.maHoaDon} Σ lô dòng ${l.dong}`).toBe(
          l.soLuongQuyDoi,
        )
      tong += l.thanhTien
    }
    const kmHd = h.khuyenMaiHoaDon.reduce((s, k) => s + k.soTienGiam, 0)
    expect(h.tongTienHang).toBe(tong)
    expect(h.tongThanhToan).toBe(tong - h.giamGiaHoaDon - kmHd)
    expect(h.chiTiet.reduce((s, l) => s + l.giamGiaHoaDonPhanBo, 0)).toBe(h.giamGiaHoaDon + kmHd)
    // DMC-26: tiền cọc đơn đặt thu trước (phiếu thu của đơn) → hóa đơn chỉ thu phần còn lại
    const coc = h.tienCocTru ?? 0
    expect(h.thanhToan.reduce((s, t) => s + t.soTien, 0)).toBe(h.tongThanhToan - h.ghiNo - coc)
    const thu = soQuy.filter((q) => q.maChungTuLienQuan === h.maHoaDon && q.loaiPhieu === 'THU')
    expect(
      thu.reduce((s, q) => s + q.soTien, 0),
      `${h.maHoaDon} phiếu thu`,
    ).toBe(h.tongThanhToan - coc)
    if (h.maDatHang) {
      expect(h.kenhBan).toBe('DAT_HANG')
      const d = datHang.find((x) => x.maDatHang === h.maDatHang)
      expect(d?.tienCoc, `${h.maHoaDon} cọc của đơn`).toBe(coc)
      if (h.trangThai === 'HOAN_THANH') expect(d?.maHoaDon, `${h.maDatHang} → hóa đơn`).toBe(h.maHoaDon)
    }
    expect(thu.every((q) => q.trangThai === (h.trangThai === 'HOAN_THANH' ? 'HOAN_THANH' : 'DA_HUY'))).toBe(
      true,
    )
  }
  for (const t of traHang) {
    expect(t.tongTienHoan).toBe(t.chiTiet.reduce((s, l) => s + l.thanhTienHoan, 0))
    for (const l of t.chiTiet)
      if (l.thanhPhan)
        for (const p of l.thanhPhan)
          expect(sumDecimal(p.lo.map((x) => x.soLuongQuyDoi))).toBe(p.soLuongQuyDoi)
      else expect(sumDecimal(l.lo.map((x) => x.soLuongQuyDoi))).toBe(l.soLuongQuyDoi)
  }
  // ---- Đơn đặt (DMC-26): giữ chỗ = Σ đơn đang giữ; tiền đơn; phiếu cọc
  const giu = new Map<string, string>()
  for (const d of datHang) {
    let tong = 0
    for (const l of d.chiTiet) {
      expect(l.thanhTien, `${d.maDatHang} dòng ${l.dong}`).toBe(
        lineAmount(l.soLuong, l.donGia) - l.giamGiaDong,
      )
      expect(l.soLuongQuyDoi).toBe(mulDecimal(l.soLuong, l.heSoQuyDoi))
      tong += l.thanhTien
      if (d.trangThai === 'DA_XAC_NHAN')
        for (const x of l.thanhPhan ?? [{ maSKU: l.maSKU, soLuongQuyDoi: l.soLuongQuyDoi }])
          giu.set(x.maSKU, addDecimal(giu.get(x.maSKU) ?? '0', x.soLuongQuyDoi))
    }
    expect(d.tongTien, `${d.maDatHang} tổng`).toBe(tong)
    expect(d.tienCoc >= 0 && d.tienCoc <= d.tongTien, `${d.maDatHang} cọc`).toBe(true)
    const phieu = soQuy.filter((q) => q.maChungTuLienQuan === d.maDatHang && q.nhomThuChi === 'COC_DAT_HANG')
    const thuCoc = phieu.filter((q) => q.loaiPhieu === 'THU').reduce((s, q) => s + q.soTien, 0)
    const chiCoc = phieu.filter((q) => q.loaiPhieu === 'CHI').reduce((s, q) => s + q.soTien, 0)
    expect(thuCoc, `${d.maDatHang} phiếu thu cọc`).toBe(d.tienCoc)
    expect(chiCoc, `${d.maDatHang} phiếu hoàn cọc`).toBe(d.xuLyCoc === 'HOAN_COC' ? d.tienCoc : 0)
    if (d.trangThai === 'HOAN_THANH')
      expect(hoaDon.find((h) => h.maHoaDon === d.maHoaDon)?.maDatHang, `${d.maDatHang} hóa đơn`).toBe(
        d.maDatHang,
      )
  }
  for (const t of ton)
    expect(normalizeDecimal(t.soLuongDaGiuCho), `giữ chỗ ${t.maSKU}`).toBe(
      normalizeDecimal(giu.get(t.maSKU) ?? '0'),
    )
  // ---- Tiền mặt trong ca = Σ tiền mặt của hóa đơn hoàn thành − Σ hoàn tiền mặt (± tiền cọc đặt hàng)
  for (const ca of caList) {
    const cashIn = hoaDon
      .filter((h) => h.maCa === ca.maCa && h.trangThai === 'HOAN_THANH')
      .flatMap((h) => h.thanhToan)
      .filter((t) => t.phuongThuc === 'TIEN_MAT')
      .reduce((s, t) => s + t.soTien, 0)
    const cashOut = traHang
      .filter((t) => t.maCa === ca.maCa && t.trangThai === 'HOAN_THANH' && t.phuongThucHoan === 'TIEN_MAT')
      .reduce((s, t) => s + t.tongTienHoan, 0)
    const coc = (loai: 'THU' | 'CHI') =>
      soQuy
        .filter(
          (q) =>
            q.maCa === ca.maCa &&
            q.nhomThuChi === 'COC_DAT_HANG' &&
            q.loaiPhieu === loai &&
            q.phuongThuc === 'TIEN_MAT' &&
            q.trangThai === 'HOAN_THANH',
        )
        .reduce((s, q) => s + q.soTien, 0)
    expect(ca.tienMatThuTrongCa, `${ca.maCa} tiền mặt thu`).toBe(cashIn + coc('THU'))
    expect(ca.tienMatChiTrongCa, `${ca.maCa} tiền mặt chi`).toBe(cashOut + coc('CHI'))
  }
}

/** Bất biến chứng từ mua hàng, công nợ, khách hàng, khuyến mại (Sprint UI-3). */
export async function assertPurchaseInvariants() {
  const [phieuNhap, lots, soQuy, ncc, thn, dhn, ton, khach, hoaDon, traHang, km] = await Promise.all([
    collection('Phieu_nhap'),
    collection('Lo_hang'),
    collection('So_quy'),
    collection('Nha_cung_cap'),
    collection('Tra_hang_nhap'),
    collection('Dat_hang_nhap'),
    collection('Ton_kho'),
    collection('Khach_hang'),
    collection('Hoa_don'),
    collection('Tra_hang'),
    collection('Khuyen_mai'),
  ])
  for (const p of phieuNhap) {
    expect(p.tongTienHang, p.maPhieuNhap).toBe(p.chiTiet.reduce((s, l) => s + l.thanhTien, 0))
    expect(p.tongCong, p.maPhieuNhap).toBe(p.tongTienHang - p.giamGiaPhieu + p.chiPhiNhap)
    for (const l of p.chiTiet) {
      expect(l.thanhTien).toBe(lineAmount(l.soLuong, l.donGia) - l.giamGia)
      expect(l.soLuongQuyDoi).toBe(mulDecimal(l.soLuong, l.heSoQuyDoi))
    }
    if (p.loaiPhieu !== 'NHAP_MUA') continue
    expect(p.daTra + p.conNo, p.maPhieuNhap).toBe(p.tongCong)
    const chi = soQuy.filter((q) => q.maChungTuLienQuan === p.maPhieuNhap && q.trangThai === 'HOAN_THANH')
    expect(
      chi.reduce((s, q) => s + q.soTien, 0),
      `${p.maPhieuNhap} phiếu chi`,
    ).toBe(p.trangThai === 'HOAN_THANH' ? p.daTra : 0)
    expect(
      chi.every((q) => q.maCa === null),
      'trả NCC từ quỹ chung',
    ).toBe(true)
    for (const l of p.chiTiet) {
      if (p.trangThai !== 'HOAN_THANH') {
        expect(l.maLoHang).toBeNull()
        continue
      }
      const lot = lots.find((x) => x.maLoHang === l.maLoHang)
      expect(lot?.maChungTuNhap, `lô của ${p.maPhieuNhap}`).toBe(p.maPhieuNhap)
      expect(lot?.soLuongNhap).toBe(l.soLuongQuyDoi)
      expect(lot?.hanSuDung).toBe(l.hanSuDung)
    }
  }
  // Công nợ NCC = Σ còn nợ phiếu nhập − Σ trả nợ − Σ (trả hàng nhập − NCC hoàn tiền)
  for (const n of ncc) {
    const tang = phieuNhap
      .filter((p) => p.maNhaCungCap === n.maNhaCungCap && p.trangThai === 'HOAN_THANH' && p.ghiNhanCongNo)
      .reduce((s, p) => s + p.conNo, 0)
    const traNo = soQuy
      .filter(
        (q) =>
          q.nhomThuChi === 'TRA_NO_NCC' && q.trangThai === 'HOAN_THANH' && q.doiTac?.ma === n.maNhaCungCap,
      )
      .reduce((s, q) => s + q.soTien, 0)
    const traHangNhap = thn
      .filter((t) => t.maNhaCungCap === n.maNhaCungCap && t.trangThai === 'HOAN_THANH')
      .reduce((s, t) => s + t.tongTien - t.nccDaHoanTien, 0)
    expect(n.congNo, `công nợ ${n.maNhaCungCap}`).toBe(tang - traNo - traHangNhap)
  }
  for (const t of thn) {
    expect(t.tongTien).toBe(t.chiTiet.reduce((s, l) => s + l.thanhTien, 0))
    const thu = soQuy.filter((q) => q.maChungTuLienQuan === t.maTraHangNhap && q.trangThai === 'HOAN_THANH')
    expect(thu.reduce((s, q) => s + q.soTien, 0)).toBe(t.nccDaHoanTien)
  }
  // Hàng chờ nhập = phần chưa nhận của đơn đã gửi / đang nhận
  const onOrder = new Map<string, string>()
  for (const d of dhn.filter((x) => x.trangThai === 'DA_GUI' || x.trangThai === 'NHAN_MOT_PHAN')) {
    for (const l of d.chiTiet) {
      const r = subDecimal(l.soLuongQuyDoi, l.soLuongQuyDoiDaNhan)
      if (compareDecimal(r, '0') > 0) onOrder.set(l.maSKU, addDecimal(onOrder.get(l.maSKU) ?? '0', r))
    }
  }
  for (const t of ton)
    expect(t.soLuongDatHangChoNhap, `chờ nhập ${t.maSKU}`).toBe(onOrder.get(t.maSKU) ?? '0')
  // Khách hàng & khuyến mại
  for (const k of khach) {
    const mua = hoaDon
      .filter((h) => h.maKhachHang === k.maKhachHang && h.trangThai === 'HOAN_THANH')
      .reduce((s, h) => s + h.tongThanhToan, 0)
    const tra = traHang
      .filter((t) => t.maKhachHang === k.maKhachHang && t.trangThai === 'HOAN_THANH')
      .reduce((s, t) => s + t.tongTienHoan, 0)
    expect(k.tongChiTieu, `tổng chi tiêu ${k.maKhachHang}`).toBe(Math.max(0, mua - tra))
  }
  for (const k of km) {
    const used = hoaDon.filter(
      (h) =>
        h.trangThai === 'HOAN_THANH' &&
        (h.khuyenMaiHoaDon.some((x) => x.maKhuyenMai === k.maKhuyenMai) ||
          h.chiTiet.some((l) => l.khuyenMai.some((x) => x.maKhuyenMai === k.maKhuyenMai))),
    ).length
    expect(k.soLuotDaDung, `lượt dùng ${k.maKhuyenMai}`).toBe(used)
  }

  // ---- Schema v2 (DMC duyệt 15/11/2026) — cùng quy tắc với check_seed I-25
  const kiemKho = await collection('Phieu_kiem_kho')
  const kmType = new Map(km.map((k) => [k.maKhuyenMai, k.hinhThuc]))
  for (const p of phieuNhap) {
    if (p.loaiPhieu === 'KIEM_KE_THUA') {
      expect(p.maNhaCungCap, `${p.maPhieuNhap} không NCC`).toBeNull()
      expect(p.maPhieuKiemKho, `${p.maPhieuNhap} trỏ phiếu kiểm kho`).not.toBeNull()
      expect([p.daTra, p.conNo, p.giamGiaPhieu, p.chiPhiNhap, p.ghiNhanCongNo], p.maPhieuNhap).toEqual([
        0,
        0,
        0,
        0,
        false,
      ])
      expect(soQuy.some((q) => q.maChungTuLienQuan === p.maPhieuNhap)).toBe(false)
    } else expect(p.maPhieuKiemKho, p.maPhieuNhap).toBeNull()
  }
  for (const k of kiemKho) {
    for (const l of k.chiTiet) {
      const counted = l.tonThucTe !== null
      if (k.trangThai === 'DA_CAN_BANG')
        expect(counted, `${k.maPhieuKiemKho} ${l.maLoHang} đã đếm`).toBe(true)
      expect(l.chenhLech === null, 'chenhLech null ⇔ chưa đếm').toBe(!counted)
      expect(l.giaTriChenhLech === null, 'giaTriChenhLech null ⇔ chưa đếm').toBe(!counted)
      if (l.maLoHangThua) {
        const extra = lots.find((x) => x.maLoHang === l.maLoHangThua)
        expect(extra?.maChungTuNhap, `lô thừa ${l.maLoHangThua}`).toBe(k.maPhieuNhapThua)
      }
    }
    if (k.maPhieuNhapThua) {
      const pn = phieuNhap.find((p) => p.maPhieuNhap === k.maPhieuNhapThua)
      expect([pn?.loaiPhieu, pn?.maPhieuKiemKho]).toEqual(['KIEM_KE_THUA', k.maPhieuKiemKho])
    }
  }
  for (const h of hoaDon)
    for (const l of h.chiTiet)
      expect(l.laHangTang, `${h.maHoaDon} dòng ${l.dong} hàng tặng`).toBe(
        l.khuyenMai.some((x) => kmType.get(x.maKhuyenMai) === 'MUA_HANG_TANG_HANG') && l.thanhTien === 0,
      )
  for (const q of soQuy)
    if (q.nhomThuChi === 'CHENH_LECH_KET_CA')
      expect(q.maChungTuLienQuan ?? '', q.maPhieu).toMatch(/^CA\d{6}$/)
}
