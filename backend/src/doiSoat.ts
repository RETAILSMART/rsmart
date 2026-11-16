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
 * Dùng bởi `npm run doi-soat` và test. Phase 5 · B6 mở rộng sang hóa đơn, sổ quỹ, công nợ khách.
 */
import type { Db } from 'mongodb'
import { addDecimal, compareDecimal, subDecimal } from '../../web/src/domain/decimal.ts'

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
