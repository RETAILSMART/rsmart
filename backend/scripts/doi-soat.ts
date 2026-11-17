/**
 * Đối soát (CHỈ ĐỌC) trên database MongoDB của backend: kho (sổ kho = tồn lô = tồn kho) và mua hàng (phiếu nhập ↔ lô,
 * công nợ nhà cung cấp, hàng chờ nhập).
 *
 *   npm run doi-soat            # in tóm tắt + tối đa 30 chênh lệch; mã thoát 1 nếu có chênh lệch
 *   npm run doi-soat -- --json  # kết quả dạng JSON (cho giám sát / cron)
 *
 * Không in chuỗi kết nối (CLAUDE.md INV-14).
 */
import { loadMongoConfig } from '../src/config.ts'
import { doiSoatBanHang, doiSoatKho, doiSoatMuaHang } from '../src/doiSoat.ts'
import { connectMongo } from '../src/install.ts'

const json = process.argv.includes('--json')

async function main() {
  const { client, db } = await connectMongo(loadMongoConfig())
  try {
    const kho = await doiSoatKho(db)
    const muaHang = await doiSoatMuaHang(db)
    const banHang = await doiSoatBanHang(db)
    const chenhLech = [...kho.chenhLech, ...muaHang.chenhLech, ...banHang.chenhLech]
    if (json) console.log(JSON.stringify({ kho, muaHang, banHang }, null, 2))
    else {
      console.log(
        `Đối soát ${kho.maCuaHang}: ${kho.soLo} lô · ${kho.soMatHang} mặt hàng · ${kho.soButToan} bút toán sổ kho · ` +
          `${muaHang.soPhieuNhap} phiếu nhập · ${muaHang.soNhaCungCap} nhà cung cấp · ${muaHang.soDonDatHang} đơn đang chờ hàng · ` +
          `${banHang.soHoaDon} hóa đơn · ${banHang.soPhieuTra} phiếu trả · ${banHang.soCa} ca`,
      )
      if (!chenhLech.length)
        console.log(
          '✔ Khớp: sổ kho = tồn lô = tồn kho; phiếu nhập ↔ lô; công nợ NCC; hàng chờ nhập; hóa đơn ↔ sổ quỹ; tiền mặt ca; chi tiêu khách; lượt KM.',
        )
      else {
        console.log(`✘ ${chenhLech.length} chênh lệch:`)
        for (const c of chenhLech.slice(0, 30)) console.log(`  [${c.loai}] ${c.ma}: ${c.chiTiet}`)
        if (chenhLech.length > 30)
          console.log(`  … và ${chenhLech.length - 30} chênh lệch khác (--json để xem hết)`)
      }
    }
    if (chenhLech.length) process.exitCode = 1
  } finally {
    await client.close()
  }
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : ''
  const safe = ['Không kết nối được MongoDB', 'Chưa cấu hình MongoDB'].some((p) => msg.startsWith(p))
  console.error(safe ? msg : `Lỗi: ${e instanceof Error ? e.name : 'không xác định'}`)
  process.exitCode = 2
})
