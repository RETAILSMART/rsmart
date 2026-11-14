// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type FixtureManifest, OUT_DIR, SEED_DIR, buildFixtureFiles } from './fixtures-lib.ts'

const files = buildFixtureFiles(SEED_DIR)
const parse = <T>(name: string): T => JSON.parse(files.get(name) ?? 'null') as T

describe('dữ liệu demo sinh từ database/seed', () => {
  it('chạy lại cho kết quả giống hệt (deterministic)', () => {
    expect([...buildFixtureFiles(SEED_DIR)]).toEqual([...files])
  })

  it('file trên đĩa khớp seed hiện tại (đã chạy npm run fixtures)', () => {
    for (const [name, content] of files) {
      expect(readFileSync(path.join(OUT_DIR, name), 'utf8'), name).toBe(content)
    }
  })

  it('số bản ghi khớp từng file seed', () => {
    const manifest = parse<FixtureManifest>('manifest.json')
    for (const [name, count] of Object.entries(manifest.soBanGhi)) {
      const seed = JSON.parse(readFileSync(path.join(SEED_DIR, `${name}.json`), 'utf8')) as unknown[]
      expect(count, name).toBe(seed.length)
    }
    expect(manifest.soBanGhi.San_pham).toBe(696)
  })

  it('khách hàng mô phỏng: 300 bản ghi gắn MO_PHONG, SĐT không trùng, bộ đếm KH tiếp nối', () => {
    expect(parse<FixtureManifest>('manifest.json').moPhongThem).toEqual({ Khach_hang: 300 })
    const kh = parse<Array<Record<string, unknown>>>('Khach_hang.json')
    expect(kh).toHaveLength(300)
    expect(kh.every((k) => k.loaiDuLieu === 'MO_PHONG' && /^0\d{9}$/.test(String(k.soDienThoai)))).toBe(true)
    expect(new Set(kh.map((k) => k.soDienThoai)).size).toBe(300)
    expect(kh.at(-1)?.maKhachHang).toBe('KH000300')
    const boDem = parse<Array<{ _id: string; giaTri: number }>>('Bo_dem.json')
    expect(boDem.find((b) => b._id === 'KH')?.giaTri).toBe(300)
  })

  it('kiểu dữ liệu theo hợp đồng API: id/ngày/số lượng là chuỗi, tiền là số nguyên', () => {
    for (const [name, content] of files) {
      expect(content, name).not.toMatch(/"\$(oid|date|numberDecimal|numberLong)"/)
    }
    const sp = parse<Array<Record<string, unknown>>>('San_pham.json')
    expect(typeof sp[0]?._id).toBe('string')
    expect(Number.isInteger(sp[0]?.giaBan)).toBe(true)
    expect(typeof sp[0]?.ngayTao).toBe('string')
    const tk = parse<Array<Record<string, unknown>>>('Ton_kho.json')
    expect(typeof tk[0]?.soLuongTon).toBe('string')
  })
})
