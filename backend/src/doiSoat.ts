/**
 * Đối soát kho trực tiếp trên MongoDB — CHỈ ĐỌC (CLAUDE.md INV-07: tồn kho = Σ sổ kho):
 *   1. Mỗi lô: Lo_hang.soLuongTon = Σ The_kho.soLuongThayDoi của lô; 0 ≤ tồn ≤ số đã nhập.
 *   2. Mỗi mặt hàng: Ton_kho.soLuongTon = Σ tồn các lô = Σ sổ kho; tonSauGiaoDich lũy kế đúng theo thuTu.
 *   3. Bút toán trỏ tới lô có thật, cùng mặt hàng; bộ đếm THE_KHO ≥ thuTu lớn nhất.
 * Tổng hợp bằng aggregation (Decimal128 cộng chính xác trong MongoDB) + duyệt sổ kho theo (maSKU, thuTu) một lượt.
 * Mua hàng (B3) — `doiSoatMuaHang`:
 *   4. Phiếu nhập: tổng cộng = tiền hàng − giảm giá phiếu + chi phí; đã trả + còn nợ = tổng cộng; mỗi dòng đã nhập kho trỏ
 *      tới lô có `maChungTuNhap` = phiếu và số đã nhập = số lượng quy đổi.
 *   5. Công nợ NCC = Σ còn nợ phiếu nhập (ghi nhận công nợ) − Σ trả nợ (sổ quỹ) − Σ (trả hàng nhập − NCC hoàn tiền).
 *   6. Hàng chờ nhập của mỗi mặt hàng = phần chưa nhận của các đơn đặt hàng đã gửi / đang nhận.
 * Bán hàng (B6) — `doiSoatBanHang`:
 *   7. Hóa đơn: thành tiền dòng, quy đổi, Σ lô, tổng tiền hàng, khách trả, phân bổ giảm giá, Σ thanh toán; phiếu thu sổ
 *      quỹ = khách trả và cùng trạng thái với hóa đơn. Phiếu trả: tổng hoàn = Σ dòng, Σ lô; phiếu chi hoàn tiền = tổng hoàn.
 *   8. Tiền mặt trong ca = Σ tiền mặt hóa đơn hoàn thành − Σ hoàn tiền mặt; ca đã kết: chênh lệch = đếm − dự kiến, có
 *      phiếu chênh lệch kết ca đúng số tiền.
 *   9. Tổng chi tiêu khách = hóa đơn − trả hàng; lượt dùng khuyến mại = số hóa đơn hoàn thành dùng KM.
 * Hóa đơn / phiếu trả đọc bằng con trỏ (không nạp cả collection một lần); sổ quỹ cộng theo chứng từ bằng aggregation.
 * Dùng bởi `npm run doi-soat` và test.
 */
import type { Db } from 'mongodb'
import {
  addDecimal,
  compareDecimal,
  mulDecimal,
  subDecimal,
  sumDecimal,
} from '../../frontend/src/domain/decimal.ts'
import { lineAmount } from '../../frontend/src/domain/money.ts'
import type {
  CaLamViecRecord,
  DatHangRecord,
  HoaDonRecord,
  TraHangRecord,
} from '../../frontend/src/nghiep-vu/records.ts'
import { fromBson } from './bson.ts'

export interface ChenhLech {
  loai:
    | 'LO_LECH_SO_KHO'
    | 'LO_NGOAI_GIOI_HAN'
    | 'TON_KHO_LECH_LO'
    | 'TON_KHO_LECH_SO_KHO'
    | 'TON_SAU_GIAO_DICH_SAI'
    | 'BUT_TOAN_LO_KHONG_HOP_LE'
    | 'BO_DEM_THE_KHO_THAP'
    | 'PHIEU_NHAP_SAI_SO_HOC'
    | 'PHIEU_NHAP_LECH_LO'
    | 'CONG_NO_NCC_LECH'
    | 'HANG_CHO_NHAP_LECH'
    | 'HOA_DON_SAI_SO_HOC'
    | 'HOA_DON_LECH_SO_QUY'
    | 'TRA_HANG_SAI_SO_HOC'
    | 'TRA_HANG_LECH_SO_QUY'
    | 'CA_LECH_TIEN_MAT'
    | 'CA_CHENH_LECH_SAI'
    | 'KHACH_HANG_LECH_CHI_TIEU'
    | 'KM_LECH_LUOT_DUNG'
    /** DMC-26: Ton_kho.soLuongDaGiuCho ≠ Σ đơn đặt đang giữ; phiếu cọc ≠ tiền cọc của đơn. */
    | 'GIU_CHO_LECH_DON_DAT'
    | 'DAT_HANG_LECH_SO_QUY'
  ma: string
  chiTiet: string
}

export interface KetQuaDoiSoat {
  maCuaHang: string
  soLo: number
  soMatHang: number
  soButToan: number
  chenhLech: ChenhLech[]
}

const dec = (v: unknown): string => (v == null ? '0' : String(v))

export async function doiSoatKho(db: Db, maCuaHang = 'CH001'): Promise<KetQuaDoiSoat> {
  const chenhLech: ChenhLech[] = []
  const push = (loai: ChenhLech['loai'], ma: string, chiTiet: string) => chenhLech.push({ loai, ma, chiTiet })

  const [lots, stock, ledgerByLot, counter] = await Promise.all([
    db
      .collection('Lo_hang')
      .find({ maCuaHang }, { projection: { maLoHang: 1, maSKU: 1, soLuongTon: 1, soLuongNhap: 1 } })
      .toArray(),
    db
      .collection('Ton_kho')
      .find({ maCuaHang }, { projection: { maSKU: 1, soLuongTon: 1 } })
      .toArray(),
    db
      .collection('The_kho')
      .aggregate<{ _id: string; tong: unknown; soButToan: number; maSKU: string[] }>([
        { $match: { maCuaHang } },
        {
          $group: {
            _id: '$maLoHang',
            tong: { $sum: '$soLuongThayDoi' },
            soButToan: { $sum: 1 },
            maSKU: { $addToSet: '$maSKU' },
          },
        },
      ])
      .toArray(),
    db.collection('Bo_dem').findOne({ _id: 'THE_KHO' as never }),
  ])

  // 1. Lô ↔ sổ kho
  const lotByCode = new Map(lots.map((l) => [String(l.maLoHang), l]))
  const ledgerOfLot = new Map(ledgerByLot.map((g) => [g._id, g]))
  const sumLotsOfSku = new Map<string, string>()
  for (const l of lots) {
    const ton = dec(l.soLuongTon)
    const ledger = dec(ledgerOfLot.get(String(l.maLoHang))?.tong)
    if (compareDecimal(ton, ledger) !== 0)
      push('LO_LECH_SO_KHO', String(l.maLoHang), `tồn lô ${ton} ≠ Σ sổ kho ${ledger}`)
    if (compareDecimal(ton, '0') < 0 || compareDecimal(ton, dec(l.soLuongNhap)) > 0)
      push('LO_NGOAI_GIOI_HAN', String(l.maLoHang), `tồn lô ${ton} ngoài [0; ${dec(l.soLuongNhap)}]`)
    const sku = String(l.maSKU)
    sumLotsOfSku.set(sku, addDecimal(sumLotsOfSku.get(sku) ?? '0', ton))
  }
  let soButToan = 0
  const sumLedgerOfSku = new Map<string, string>()
  for (const g of ledgerByLot) {
    soButToan += g.soButToan
    const lot = lotByCode.get(g._id)
    if (!lot || g.maSKU.length !== 1 || g.maSKU[0] !== lot.maSKU)
      push(
        'BUT_TOAN_LO_KHONG_HOP_LE',
        g._id,
        lot ? `bút toán ghi mã hàng ${g.maSKU.join(', ')}` : 'lô không tồn tại',
      )
    for (const sku of g.maSKU)
      sumLedgerOfSku.set(sku, addDecimal(sumLedgerOfSku.get(sku) ?? '0', dec(g.tong)))
  }

  // 2. Tồn kho ↔ lô ↔ sổ kho
  for (const t of stock) {
    const sku = String(t.maSKU)
    const ton = dec(t.soLuongTon)
    const lotsSum = sumLotsOfSku.get(sku) ?? '0'
    const ledgerSum = sumLedgerOfSku.get(sku) ?? '0'
    if (compareDecimal(ton, lotsSum) !== 0) push('TON_KHO_LECH_LO', sku, `Ton_kho ${ton} ≠ Σ lô ${lotsSum}`)
    if (compareDecimal(ton, ledgerSum) !== 0)
      push('TON_KHO_LECH_SO_KHO', sku, `Ton_kho ${ton} ≠ Σ sổ kho ${ledgerSum}`)
  }

  // tonSauGiaoDich lũy kế theo thứ tự ghi sổ (index maCuaHang + maSKU + thuTu)
  let curSku: string | null = null
  let running = '0'
  let maxThuTu = 0
  const cursor = db
    .collection('The_kho')
    .find({ maCuaHang }, { projection: { maSKU: 1, thuTu: 1, soLuongThayDoi: 1, tonSauGiaoDich: 1 } })
    .sort({ maCuaHang: 1, maSKU: 1, thuTu: 1 })
  for await (const e of cursor) {
    const sku = String(e.maSKU)
    if (sku !== curSku) {
      curSku = sku
      running = '0'
    }
    running = addDecimal(running, dec(e.soLuongThayDoi))
    if (compareDecimal(running, dec(e.tonSauGiaoDich)) !== 0)
      push(
        'TON_SAU_GIAO_DICH_SAI',
        `${sku} #${e.thuTu}`,
        `ghi ${dec(e.tonSauGiaoDich)}, lũy kế đúng ${running}`,
      )
    maxThuTu = Math.max(maxThuTu, Number(e.thuTu))
  }

  // 3. Bộ đếm số thứ tự sổ kho không được lùi (sẽ cấp trùng thuTu)
  const giaTri = Number(counter?.giaTri ?? 0)
  if (giaTri < maxThuTu)
    push('BO_DEM_THE_KHO_THAP', 'THE_KHO', `bộ đếm ${giaTri} < thuTu lớn nhất ${maxThuTu}`)

  return { maCuaHang, soLo: lots.length, soMatHang: stock.length, soButToan, chenhLech }
}

export interface KetQuaDoiSoatMuaHang {
  soPhieuNhap: number
  soNhaCungCap: number
  soDonDatHang: number
  chenhLech: ChenhLech[]
}

export async function doiSoatMuaHang(db: Db, maCuaHang = 'CH001'): Promise<KetQuaDoiSoatMuaHang> {
  const chenhLech: ChenhLech[] = []
  const push = (loai: ChenhLech['loai'], ma: string, chiTiet: string) => chenhLech.push({ loai, ma, chiTiet })
  const [phieuNhap, ncc, thn, traNo, dhn, stock, lots] = await Promise.all([
    db.collection('Phieu_nhap').find({ maCuaHang }).toArray(),
    db
      .collection('Nha_cung_cap')
      .find({}, { projection: { maNhaCungCap: 1, congNo: 1 } })
      .toArray(),
    db
      .collection('Tra_hang_nhap')
      .find(
        { maCuaHang, trangThai: 'HOAN_THANH' },
        { projection: { maNhaCungCap: 1, tongTien: 1, nccDaHoanTien: 1 } },
      )
      .toArray(),
    db
      .collection('So_quy')
      .aggregate<{ _id: string; tong: number }>([
        { $match: { maCuaHang, nhomThuChi: 'TRA_NO_NCC', trangThai: 'HOAN_THANH' } },
        { $group: { _id: '$doiTac.ma', tong: { $sum: '$soTien' } } },
      ])
      .toArray(),
    db
      .collection('Dat_hang_nhap')
      .find({ maCuaHang, trangThai: { $in: ['DA_GUI', 'NHAN_MOT_PHAN'] } }, { projection: { chiTiet: 1 } })
      .toArray(),
    db
      .collection('Ton_kho')
      .find({ maCuaHang }, { projection: { maSKU: 1, soLuongDatHangChoNhap: 1 } })
      .toArray(),
    db
      .collection('Lo_hang')
      .find({ maCuaHang }, { projection: { maLoHang: 1, maChungTuNhap: 1, soLuongNhap: 1 } })
      .toArray(),
  ])

  // 4. Phiếu nhập
  const lotByCode = new Map(lots.map((l) => [String(l.maLoHang), l]))
  const conNoByNcc = new Map<string, number>()
  for (const p of phieuNhap) {
    const ma = String(p.maPhieuNhap)
    const tongTienHang = Number(p.tongTienHang)
    if (Number(p.tongCong) !== tongTienHang - Number(p.giamGiaPhieu) + Number(p.chiPhiNhap))
      push('PHIEU_NHAP_SAI_SO_HOC', ma, `tổng cộng ${p.tongCong} ≠ tiền hàng − giảm giá + chi phí`)
    if (p.loaiPhieu === 'NHAP_MUA' && Number(p.daTra) + Number(p.conNo) !== Number(p.tongCong))
      push('PHIEU_NHAP_SAI_SO_HOC', ma, `đã trả ${p.daTra} + còn nợ ${p.conNo} ≠ tổng cộng ${p.tongCong}`)
    if (p.trangThai !== 'HOAN_THANH') continue
    for (const l of (p.chiTiet ?? []) as Array<Record<string, unknown>>) {
      const lot = l.maLoHang ? lotByCode.get(String(l.maLoHang)) : undefined
      if (
        !lot ||
        lot.maChungTuNhap !== ma ||
        compareDecimal(dec(lot.soLuongNhap), dec(l.soLuongQuyDoi)) !== 0
      )
        push(
          'PHIEU_NHAP_LECH_LO',
          `${ma} dòng ${l.dong}`,
          lot ? `lô ${lot.maLoHang} không khớp phiếu` : 'không có lô',
        )
    }
    if (p.ghiNhanCongNo && p.maNhaCungCap)
      conNoByNcc.set(String(p.maNhaCungCap), (conNoByNcc.get(String(p.maNhaCungCap)) ?? 0) + Number(p.conNo))
  }

  // 5. Công nợ nhà cung cấp
  const traNoByNcc = new Map(traNo.map((g) => [String(g._id), g.tong]))
  const thnByNcc = new Map<string, number>()
  for (const t of thn)
    thnByNcc.set(
      String(t.maNhaCungCap),
      (thnByNcc.get(String(t.maNhaCungCap)) ?? 0) + Number(t.tongTien) - Number(t.nccDaHoanTien),
    )
  for (const n of ncc) {
    const ma = String(n.maNhaCungCap)
    const expected = (conNoByNcc.get(ma) ?? 0) - (traNoByNcc.get(ma) ?? 0) - (thnByNcc.get(ma) ?? 0)
    if (Number(n.congNo) !== expected)
      push('CONG_NO_NCC_LECH', ma, `công nợ ghi ${n.congNo}, theo chứng từ ${expected}`)
  }

  // 6. Hàng chờ nhập
  const onOrder = new Map<string, string>()
  for (const d of dhn)
    for (const l of (d.chiTiet ?? []) as Array<Record<string, unknown>>) {
      const r = subDecimal(dec(l.soLuongQuyDoi), dec(l.soLuongQuyDoiDaNhan))
      if (compareDecimal(r, '0') > 0)
        onOrder.set(String(l.maSKU), addDecimal(onOrder.get(String(l.maSKU)) ?? '0', r))
    }
  for (const t of stock) {
    const expected = onOrder.get(String(t.maSKU)) ?? '0'
    if (compareDecimal(dec(t.soLuongDatHangChoNhap), expected) !== 0)
      push(
        'HANG_CHO_NHAP_LECH',
        String(t.maSKU),
        `ghi ${dec(t.soLuongDatHangChoNhap)}, theo đơn đặt hàng ${expected}`,
      )
  }

  return { soPhieuNhap: phieuNhap.length, soNhaCungCap: ncc.length, soDonDatHang: dhn.length, chenhLech }
}

export interface KetQuaDoiSoatBanHang {
  soHoaDon: number
  soPhieuTra: number
  soCa: number
  chenhLech: ChenhLech[]
}

export async function doiSoatBanHang(db: Db, maCuaHang = 'CH001'): Promise<KetQuaDoiSoatBanHang> {
  const chenhLech: ChenhLech[] = []
  const push = (loai: ChenhLech['loai'], ma: string, chiTiet: string) => chenhLech.push({ loai, ma, chiTiet })

  // Sổ quỹ theo chứng từ liên quan: tổng phiếu THU / CHI và trạng thái
  const quy = new Map<string, { thu: number; chi: number; trangThai: Set<string> }>()
  for await (const g of db.collection('So_quy').aggregate<{
    _id: { ma: string; loai: string; trangThai: string }
    tong: unknown
  }>([
    { $match: { maCuaHang, maChungTuLienQuan: { $ne: null } } },
    {
      $group: {
        _id: { ma: '$maChungTuLienQuan', loai: '$loaiPhieu', trangThai: '$trangThai' },
        tong: { $sum: '$soTien' },
      },
    },
  ])) {
    const cur = quy.get(g._id.ma) ?? { thu: 0, chi: 0, trangThai: new Set<string>() }
    if (g._id.trangThai === 'HOAN_THANH') {
      if (g._id.loai === 'THU') cur.thu += Number(g.tong)
      else cur.chi += Number(g.tong)
    }
    cur.trangThai.add(`${g._id.loai}:${g._id.trangThai}`)
    quy.set(g._id.ma, cur)
  }

  const cashIn = new Map<string, number>()
  const cashOut = new Map<string, number>()
  const chiTieu = new Map<string, number>()
  const luotKm = new Map<string, number>()
  let soHoaDon = 0
  for await (const raw of db.collection('Hoa_don').find({ maCuaHang })) {
    soHoaDon++
    const h = fromBson(raw) as HoaDonRecord
    const sai = (chiTiet: string) => push('HOA_DON_SAI_SO_HOC', h.maHoaDon, chiTiet)
    let tong = 0
    for (const l of h.chiTiet) {
      const km = l.khuyenMai.reduce((x, k) => x + k.soTienGiam, 0)
      if (l.thanhTien !== lineAmount(l.soLuong, l.donGia) - l.giamGiaDong - km)
        sai(`dòng ${l.dong}: thành tiền ${l.thanhTien} ≠ SL × đơn giá − giảm giá − KM`)
      if (compareDecimal(l.soLuongQuyDoi, mulDecimal(l.soLuong, l.heSoQuyDoi)) !== 0)
        sai(`dòng ${l.dong}: số lượng quy đổi sai`)
      if (l.thanhPhan) {
        // DMC-27: dòng combo — lô ở từng thành phần; doanh thu phân bổ đủ
        for (const p of l.thanhPhan) {
          if (compareDecimal(sumDecimal(p.lo.map((x) => x.soLuongQuyDoi)), p.soLuongQuyDoi) !== 0)
            sai(`dòng ${l.dong} (combo): Σ lô ${p.maSKU} ≠ số lượng thành phần`)
          if (compareDecimal(p.soLuongQuyDoi, mulDecimal(l.soLuongQuyDoi, p.dinhMuc)) !== 0)
            sai(`dòng ${l.dong} (combo): ${p.maSKU} ≠ SL combo × định mức`)
        }
        if (l.thanhPhan.reduce((x, p) => x + p.doanhThuPhanBo, 0) !== l.thanhTien - l.giamGiaHoaDonPhanBo)
          sai(`dòng ${l.dong} (combo): doanh thu phân bổ ≠ thực thu của dòng`)
      } else if (compareDecimal(sumDecimal(l.lo.map((x) => x.soLuongQuyDoi)), l.soLuongQuyDoi) !== 0)
        sai(`dòng ${l.dong}: Σ lô ≠ số lượng quy đổi`)
      tong += l.thanhTien
    }
    const kmHd = h.khuyenMaiHoaDon.reduce((x, k) => x + k.soTienGiam, 0)
    if (h.tongTienHang !== tong) sai(`tổng tiền hàng ${h.tongTienHang} ≠ Σ dòng ${tong}`)
    if (h.tongThanhToan !== tong - h.giamGiaHoaDon - kmHd) sai(`khách trả ${h.tongThanhToan} sai`)
    if (h.chiTiet.reduce((x, l) => x + l.giamGiaHoaDonPhanBo, 0) !== h.giamGiaHoaDon + kmHd)
      sai('phân bổ giảm giá hóa đơn xuống dòng không đủ')
    // DMC-26: tiền cọc đơn đặt đã thu trước (phiếu thu của đơn) → hóa đơn chỉ thu phần còn lại
    const canThu = h.tongThanhToan - (h.tienCocTru ?? 0)
    if (h.thanhToan.reduce((x, t) => x + t.soTien, 0) !== canThu - h.ghiNo) sai('Σ thanh toán ≠ khách trả')
    const q = quy.get(h.maHoaDon)
    const done = h.trangThai === 'HOAN_THANH'
    const thuThat = q?.thu ?? 0
    const thuHuy = q?.trangThai.has('THU:DA_HUY') ?? false
    if (done ? thuThat !== canThu : thuThat !== 0 || (canThu > 0 && !thuHuy))
      push(
        'HOA_DON_LECH_SO_QUY',
        h.maHoaDon,
        done ? `phiếu thu ${thuThat} ≠ khách trả ${canThu}` : 'hóa đơn đã hủy nhưng phiếu thu chưa hủy',
      )
    if (!done) continue
    if (h.maCa) {
      const cash = h.thanhToan.filter((t) => t.phuongThuc === 'TIEN_MAT').reduce((x, t) => x + t.soTien, 0)
      cashIn.set(h.maCa, (cashIn.get(h.maCa) ?? 0) + cash)
    }
    if (h.maKhachHang) chiTieu.set(h.maKhachHang, (chiTieu.get(h.maKhachHang) ?? 0) + h.tongThanhToan)
    const codes = new Set([
      ...h.chiTiet.flatMap((l) => l.khuyenMai.map((k) => k.maKhuyenMai)),
      ...h.khuyenMaiHoaDon.map((k) => k.maKhuyenMai),
    ])
    for (const c of codes) luotKm.set(c, (luotKm.get(c) ?? 0) + 1)
  }

  let soPhieuTra = 0
  for await (const raw of db.collection('Tra_hang').find({ maCuaHang })) {
    soPhieuTra++
    const t = fromBson(raw) as TraHangRecord
    if (t.tongTienHoan !== t.chiTiet.reduce((x, l) => x + l.thanhTienHoan, 0))
      push('TRA_HANG_SAI_SO_HOC', t.maTraHang, `tổng hoàn ${t.tongTienHoan} ≠ Σ dòng`)
    for (const l of t.chiTiet)
      for (const x of l.thanhPhan ?? [{ maSKU: l.maSKU, soLuongQuyDoi: l.soLuongQuyDoi, lo: l.lo }])
        if (compareDecimal(sumDecimal(x.lo.map((y) => y.soLuongQuyDoi)), x.soLuongQuyDoi) !== 0)
          push('TRA_HANG_SAI_SO_HOC', t.maTraHang, `dòng ${l.dong}: Σ lô ${x.maSKU} ≠ số lượng quy đổi`)
    if (t.trangThai !== 'HOAN_THANH') continue
    const chi = quy.get(t.maTraHang)?.chi ?? 0
    if (chi !== t.tongTienHoan)
      push('TRA_HANG_LECH_SO_QUY', t.maTraHang, `phiếu chi ${chi} ≠ tổng hoàn ${t.tongTienHoan}`)
    if (t.maCa && t.phuongThucHoan === 'TIEN_MAT')
      cashOut.set(t.maCa, (cashOut.get(t.maCa) ?? 0) + t.tongTienHoan)
    if (t.maKhachHang) chiTieu.set(t.maKhachHang, (chiTieu.get(t.maKhachHang) ?? 0) - t.tongTienHoan)
  }

  // DMC-26: tiền cọc đơn đặt nhận / hoàn bằng tiền mặt nằm trong ca
  for await (const p of db.collection('So_quy').find(
    {
      maCuaHang,
      nhomThuChi: 'COC_DAT_HANG',
      phuongThuc: 'TIEN_MAT',
      trangThai: 'HOAN_THANH',
      maCa: { $ne: null },
    },
    { projection: { maCa: 1, loaiPhieu: 1, soTien: 1 } },
  )) {
    const m = p.loaiPhieu === 'THU' ? cashIn : cashOut
    m.set(String(p.maCa), (m.get(String(p.maCa)) ?? 0) + Number(p.soTien))
  }
  // DMC-26: giữ chỗ = Σ đơn đang giữ; phiếu cọc khớp tiền cọc của đơn
  const giu = new Map<string, string>()
  for await (const raw of db.collection('Dat_hang').find({ maCuaHang })) {
    const d = fromBson(raw) as DatHangRecord
    if (d.trangThai === 'DA_XAC_NHAN')
      for (const l of d.chiTiet)
        for (const x of l.thanhPhan ?? [{ maSKU: l.maSKU, soLuongQuyDoi: l.soLuongQuyDoi }])
          giu.set(x.maSKU, addDecimal(giu.get(x.maSKU) ?? '0', x.soLuongQuyDoi))
    const q = quy.get(d.maDatHang)
    const hoan = d.xuLyCoc === 'HOAN_COC' ? d.tienCoc : 0
    if ((q?.thu ?? 0) !== d.tienCoc || (q?.chi ?? 0) !== hoan)
      push(
        'DAT_HANG_LECH_SO_QUY',
        d.maDatHang,
        `phiếu thu cọc ${q?.thu ?? 0} / hoàn ${q?.chi ?? 0}, đơn cọc ${d.tienCoc} / hoàn ${hoan}`,
      )
  }
  for await (const t of db
    .collection('Ton_kho')
    .find({ maCuaHang }, { projection: { maSKU: 1, soLuongDaGiuCho: 1 } })) {
    const ghi = dec(t.soLuongDaGiuCho)
    const dung = giu.get(String(t.maSKU)) ?? '0'
    if (compareDecimal(ghi, dung) !== 0)
      push('GIU_CHO_LECH_DON_DAT', String(t.maSKU), `giữ chỗ ghi ${ghi} ≠ Σ đơn đặt đang giữ ${dung}`)
  }

  let soCa = 0
  for await (const raw of db.collection('Ca_lam_viec').find({ maCuaHang })) {
    soCa++
    const ca = fromBson(raw) as CaLamViecRecord
    const thu = cashIn.get(ca.maCa) ?? 0
    const chi = cashOut.get(ca.maCa) ?? 0
    if (ca.tienMatThuTrongCa !== thu || ca.tienMatChiTrongCa !== chi)
      push(
        'CA_LECH_TIEN_MAT',
        ca.maCa,
        `ca ghi thu ${ca.tienMatThuTrongCa} / chi ${ca.tienMatChiTrongCa}, theo chứng từ thu ${thu} / chi ${chi}`,
      )
    if (ca.trangThai !== 'DA_DONG' || ca.tienCuoiCaThucTe === null) continue
    const duKien = ca.tienDauCa + ca.tienMatThuTrongCa - ca.tienMatChiTrongCa
    if (ca.chenhLech !== ca.tienCuoiCaThucTe - duKien)
      push(
        'CA_CHENH_LECH_SAI',
        ca.maCa,
        `chênh lệch ${ca.chenhLech} ≠ đếm − dự kiến ${ca.tienCuoiCaThucTe - duKien}`,
      )
    const q = quy.get(ca.maCa)
    const ghi = (q?.thu ?? 0) + (q?.chi ?? 0)
    if (ghi !== Math.abs(ca.chenhLech ?? 0))
      push(
        'CA_CHENH_LECH_SAI',
        ca.maCa,
        `phiếu chênh lệch kết ca ${ghi} ≠ |chênh lệch| ${Math.abs(ca.chenhLech ?? 0)}`,
      )
  }

  for await (const k of db
    .collection('Khach_hang')
    .find({}, { projection: { maKhachHang: 1, tongChiTieu: 1 } })) {
    const expected = Math.max(0, chiTieu.get(String(k.maKhachHang)) ?? 0)
    if (Number(k.tongChiTieu) !== expected)
      push(
        'KHACH_HANG_LECH_CHI_TIEU',
        String(k.maKhachHang),
        `ghi ${k.tongChiTieu}, theo hóa đơn − trả hàng ${expected}`,
      )
  }
  for await (const km of db
    .collection('Khuyen_mai')
    .find({}, { projection: { maKhuyenMai: 1, soLuotDaDung: 1 } })) {
    const expected = luotKm.get(String(km.maKhuyenMai)) ?? 0
    if (Number(km.soLuotDaDung) !== expected)
      push(
        'KM_LECH_LUOT_DUNG',
        String(km.maKhuyenMai),
        `ghi ${km.soLuotDaDung} lượt, hóa đơn dùng ${expected}`,
      )
  }

  return { soHoaDon, soPhieuTra, soCa, chenhLech }
}
