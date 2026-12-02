/**
 * Sao lưu MongoDB (CLAUDE.md §17) — chủ dự án chốt 18/11/2026: mã hóa AES-256 bằng khóa riêng, chép ra ổ ngoài, giữ 14 bản
 * hằng ngày + 8 bản Chủ nhật. Kiểm: sao lưu → khôi phục vào database MỚI → dữ liệu trùng khớp; sai khóa / file bị sửa bị
 * từ chối trước khi ghi; file không chứa dữ liệu đọc được; chuỗi kết nối không lộ; API giống bản demo khi không có dịch vụ.
 */
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import {
  backupName,
  createBackup,
  createBackupService,
  filesToDelete,
  listBackups,
  keyId,
  restoreBackup,
  verifyBackup,
} from '../src/backup.ts'
import { type TestBackend, startBackend } from './harness.ts'
import { Twin } from './twin.ts'

let be: TestBackend
let t: Twin
const key = randomBytes(32)
const DB = 'rsmart_test_sao_luu'
let dir: string

beforeAll(async () => {
  be = await startBackend(DB)
  t = await new Twin(be).init()
  t.resetDemo()
  dir = mkdtempSync(path.join(tmpdir(), 'rsmart-sl-test-'))
})
afterAll(async () => be?.close())

const uri = () => inject('mongoUri')

describe('Sao lưu → khôi phục', () => {
  let file: string

  it('sao lưu mã hóa, khôi phục vào database mới trùng khớp từng collection', async () => {
    const copyDir = path.join(dir, 'o-ngoai')
    mkdirSync(copyDir)
    const r = await createBackup({ mongoUri: uri(), dbName: DB, key, dir, copyDir })
    file = path.join(dir, r.file)
    expect(r.copied).toBe(true)
    expect(existsSync(path.join(copyDir, r.file))).toBe(true)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const raw = readFileSync(file)
    expect(raw.subarray(0, 5).toString()).toBe('RSMB1')
    expect(raw.includes(Buffer.from('San_pham'))).toBe(false) // không đọc được khi chưa giải mã
    await restoreBackup({ file, key, mongoUri: uri(), fromDb: DB, toDb: `${DB}_kp` })
    const target = be.client.db(`${DB}_kp`)
    for (const c of ['San_pham', 'Lo_hang', 'Ton_kho', 'Cau_hinh', 'Nguoi_dung', 'The_kho']) {
      expect(await target.collection(c).countDocuments(), c).toBe(await be.db.collection(c).countDocuments())
    }
    const a = await be.db.collection('San_pham').findOne({ maSKU: 'SP000001' }, { projection: { _id: 0 } })
    const b = await target.collection('San_pham').findOne({ maSKU: 'SP000001' }, { projection: { _id: 0 } })
    expect(b).toEqual(a)
  })

  it('sai khóa / file bị sửa → từ chối trước khi ghi; không phải file sao lưu → báo rõ', async () => {
    await expect(verifyBackup(file, randomBytes(32))).rejects.toThrow('Sai khóa sao lưu hoặc file đã bị sửa')
    const bad = path.join(dir, 'hong.rsmb')
    const buf = readFileSync(file)
    buf[40] = (buf[40] as number) ^ 0xff
    writeFileSync(bad, buf)
    await expect(
      restoreBackup({ file: bad, key, mongoUri: uri(), fromDb: DB, toDb: `${DB}_hong` }),
    ).rejects.toThrow('Sai khóa sao lưu hoặc file đã bị sửa')
    expect((await be.client.db(`${DB}_hong`).listCollections().toArray()).length).toBe(0)
    writeFileSync(path.join(dir, 'x.rsmb'), 'không phải sao lưu, đủ dài để qua kiểm độ dài tối thiểu')
    await expect(verifyBackup(path.join(dir, 'x.rsmb'), key)).rejects.toThrow(
      'Không phải file sao lưu RSMart',
    )
  })

  it('bản trước thao tác lớn: tên _truoc-…, danh sách ghi nhãn, bản tạo sau cùng phút không xóa nó', async () => {
    const at = new Date('2026-11-18T07:36:00Z')
    const r = await createBackup({ mongoUri: uri(), dbName: DB, key, dir, now: () => at, truoc: 'ban-that' })
    expect(r.file).toBe('rsmart_20261118T1436_truoc-ban-that.rsmb')
    const r2 = await createBackup({
      mongoUri: uri(),
      dbName: DB,
      key,
      dir,
      now: () => new Date(at.getTime() + 60_000),
    })
    expect(r2.deleted).not.toContain(r.file)
    expect(listBackups(dir).find((b) => b.file === r.file)).toMatchObject({ truocThaoTac: 'ban-that' })
    expect(listBackups(dir).find((b) => b.file === r2.file)).toMatchObject({ truocThaoTac: null })
  })

  it('ổ ngoài chưa cắm → vẫn sao lưu, báo chưa chép; lỗi kết nối không lộ chuỗi kết nối', async () => {
    const r = await createBackup({
      mongoUri: uri(),
      dbName: DB,
      key,
      dir,
      copyDir: path.join(dir, 'khong-co'),
    })
    expect([r.copied, r.copyError]).toEqual([false, 'Không thấy thư mục chép ra ngoài (ổ ngoài chưa cắm?)'])
    const badUri = 'mongodb://nguoidung:matkhaubimat@127.0.0.1:1/x?serverSelectionTimeoutMS=500'
    const err = await createBackup({ mongoUri: badUri, dbName: DB, key, dir }).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect(String(err)).not.toContain('matkhaubimat')
  })

  it('dịch vụ: sao lưu ngay → trạng thái, danh sách, mã khóa; không hẹn giờ trong test', async () => {
    const svc = createBackupService({ mongoUri: uri(), dbName: DB, key, dir, schedule: null })
    await svc.runNow('ND001')
    const st = await svc.status()
    expect(st.lanCuoi).toMatchObject({ thanhCong: true, nguoiChay: 'ND001' })
    expect(st.maKhoa).toBe(keyId(key))
    expect(st.quaHan).toBe(false)
    expect(st.danhSach.length).toBeGreaterThan(0)
    expect([st.batTuDong, st.lanTiepTheo]).toEqual([false, null])
    // Tải về: đúng nội dung file; tên ngoài mẫu (đi ra ngoài thư mục, file khác) → null
    const f = st.danhSach[0]!.file
    expect(Buffer.from((await svc.readFile(f))!)).toEqual(readFileSync(path.join(dir, f)))
    for (const bad of ['../' + f, 'backup_status.json', 'rsmart_20260101T0000.rsmb', ''])
      expect(await svc.readFile(bad), bad).toBeNull()
    svc.stop()
  })
})

describe('Giữ mọi bản 48 giờ + 14 ngày + 8 Chủ nhật + bản trước thao tác lớn', () => {
  it('tên file theo giờ VN', () => {
    expect(backupName(new Date('2026-11-17T18:30:00Z'))).toBe('rsmart_20261118T0130.rsmb')
    expect(backupName(new Date('2026-11-18T07:36:00Z'), 'ban-that')).toBe(
      'rsmart_20261118T1436_truoc-ban-that.rsmb',
    )
    expect(() => backupName(new Date(), 'Bán thật')).toThrow('Nhãn thao tác')
  })

  it('bản mới nhất mỗi ngày của 14 ngày + mỗi Chủ nhật của 8 Chủ nhật, bỏ bản trùng ngày', () => {
    const names: string[] = []
    for (let i = 0; i < 100; i++) {
      const d = new Date(Date.UTC(2026, 10, 18) - i * 86_400_000)
        .toISOString()
        .slice(0, 10)
        .replaceAll('-', '')
      names.push(`rsmart_${d}T0130.rsmb`)
      if (i === 0) names.push(`rsmart_${d}T1000.rsmb`) // sao lưu tay cùng ngày
    }
    names.push('backup_status.json')
    // "Bây giờ" = 3 ngày sau bản mới nhất → ngoài 48 giờ, quy tắc theo ngày áp như cũ
    const del = new Set(filesToDelete(names, new Date('2026-11-21T03:00:00Z')))
    const kept = names.filter((n) => n.endsWith('.rsmb') && !del.has(n))
    expect(kept).toContain('rsmart_20261118T1000.rsmb')
    expect(kept).not.toContain('rsmart_20261118T0130.rsmb') // trùng ngày, quá 48 giờ → giữ bản mới hơn
    const days = kept.map((n) => n.slice(7, 15))
    const sundays = days.filter(
      (d) => new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T00:00:00Z`).getUTCDay() === 0,
    )
    expect(sundays.length).toBe(8 + 0) // 8 Chủ nhật gần nhất (2 trong 14 ngày đã gồm sẵn)
    expect(kept.length).toBe(14 + 8 - 2)
    expect(del.has('backup_status.json')).toBe(false)
  })

  it('trong 48 giờ giữ MỌI bản (bản tạo tay không thay bản tự động cùng ngày); bản trước thao tác lớn không bao giờ xóa', () => {
    // Sự cố diễn tập 18/11/2026: bản tự sao lưu trước init-db --ban-that (14:36) bị bản tạo tay 21:13 cùng ngày xóa
    const names = [
      'rsmart_20261118T1436_truoc-ban-that.rsmb',
      'rsmart_20261118T2113.rsmb',
      'rsmart_20261117T0130.rsmb',
      'rsmart_20261117T0900.rsmb',
      'rsmart_20250101T0900_truoc-tao-lai.rsmb', // rất cũ, ngoài 14 ngày / 8 Chủ nhật
      'rsmart_20250102T0130.rsmb', // vẫn trong "14 ngày có bản sao lưu" gần nhất
    ]
    const now = new Date('2026-11-18T14:20:00Z') // 21:20 giờ VN
    expect(filesToDelete(names, now)).toEqual([])
    // 3 ngày sau: bản thường cùng ngày cũ bị gộp, bản trước thao tác lớn vẫn còn
    const later = filesToDelete(names, new Date('2026-11-21T14:20:00Z'))
    expect(later).toEqual(['rsmart_20261117T0130.rsmb'])
    expect(later).not.toContain('rsmart_20261118T1436_truoc-ban-that.rsmb')
  })
})

describe('API sao lưu giống bản demo khi không có dịch vụ', () => {
  it('GET trả null, POST báo không khả dụng, thu ngân không có quyền', async () => {
    await t.same('GET', '/sao-luu', 'CHU_CUA_HANG')
    await t.same('POST', '/sao-luu', 'CHU_CUA_HANG', {})
    await t.same('GET', '/sao-luu', 'THU_NGAN')
    await t.same('GET', '/sao-luu/tai-ve?file=rsmart_20261101T0130.rsmb', 'CHU_CUA_HANG')
    await t.same('GET', '/sao-luu/tai-ve?file=rsmart_20261101T0130.rsmb', 'THU_NGAN')
    expect(t.history).toEqual([
      '200 GET /sao-luu',
      '409 POST /sao-luu',
      '403 GET /sao-luu',
      '404 GET /sao-luu/tai-ve?file=rsmart_20261101T0130.rsmb',
      '403 GET /sao-luu/tai-ve?file=rsmart_20261101T0130.rsmb',
    ])
    expect(readdirSync(dir).some((n) => n.endsWith('.tmp'))).toBe(false)
  })
})
