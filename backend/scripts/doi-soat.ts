/**
 * Đối soát kho (CHỈ ĐỌC): sổ kho = tồn lô = tồn kho trên database MongoDB của backend.
 *
 *   npm run doi-soat            # in tóm tắt + tối đa 30 chênh lệch; mã thoát 1 nếu có chênh lệch
 *   npm run doi-soat -- --json  # kết quả dạng JSON (cho giám sát / cron)
 *
 * Không in chuỗi kết nối (CLAUDE.md INV-14).
 */
import { loadMongoConfig } from '../src/config.ts'
import { doiSoatKho } from '../src/doiSoat.ts'
import { connectMongo } from '../src/install.ts'

const json = process.argv.includes('--json')

async function main() {
  const { client, db } = await connectMongo(loadMongoConfig())
  try {
    const kq = await doiSoatKho(db)
    if (json) console.log(JSON.stringify(kq, null, 2))
    else {
      console.log(
        `Đối soát kho ${kq.maCuaHang}: ${kq.soLo} lô · ${kq.soMatHang} mặt hàng · ${kq.soButToan} bút toán sổ kho`,
      )
      if (!kq.chenhLech.length)
        console.log('✔ Khớp: sổ kho = tồn lô = tồn kho, tồn sau giao dịch lũy kế đúng.')
      else {
        console.log(`✘ ${kq.chenhLech.length} chênh lệch:`)
        for (const c of kq.chenhLech.slice(0, 30)) console.log(`  [${c.loai}] ${c.ma}: ${c.chiTiet}`)
        if (kq.chenhLech.length > 30)
          console.log(`  … và ${kq.chenhLech.length - 30} chênh lệch khác (--json để xem hết)`)
      }
    }
    if (kq.chenhLech.length) process.exitCode = 1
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
