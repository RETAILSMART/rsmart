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
