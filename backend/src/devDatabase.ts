/**
 * Database dùng cho test và máy chủ thử: tạo collection kèm $jsonSchema validator + index (database/schema — cùng cách
 * apply_schema.js), nạp database/seed (EJSON), đặt mật khẩu thử cho 4 tài khoản seed. KHÔNG dùng cho database thật
 * (database thật khởi tạo bằng ./database/scripts/init_db.sh, mật khẩu do chủ cửa hàng đặt bằng tai-khoan:dat-mat-khau).
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { hash } from '@node-rs/argon2'
import { BSON, type Db } from 'mongodb'
import { ROOT_DIR } from './config.ts'

export const SCHEMA_DIR = path.join(ROOT_DIR, 'database', 'schema')
export const SEED_DIR = path.join(ROOT_DIR, 'database', 'seed')

export async function createSchemaAndSeed(db: Db): Promise<void> {
  const indexes = JSON.parse(readFileSync(path.join(SCHEMA_DIR, 'indexes.json'), 'utf8')) as Record<
    string,
    Array<{ key: Record<string, 1 | -1 | 'text'>; options: Record<string, unknown> }>
  >
  for (const f of readdirSync(SCHEMA_DIR).filter((x) => x.endsWith('.json') && x !== 'indexes.json')) {
    const name = f.replace(/\.json$/, '')
    const schema = JSON.parse(readFileSync(path.join(SCHEMA_DIR, f), 'utf8')) as Record<string, unknown>
    await db.createCollection(name, {
      validator: { $jsonSchema: schema },
      validationLevel: 'strict',
      validationAction: 'error',
    })
    for (const ix of indexes[name] ?? []) await db.collection(name).createIndex(ix.key, ix.options)
  }
  for (const f of readdirSync(SEED_DIR).filter((x) => x.endsWith('.json'))) {
    const docs = BSON.EJSON.parse(readFileSync(path.join(SEED_DIR, f), 'utf8'), { relaxed: false }) as Array<
      Record<string, unknown>
    >
    if (docs.length) await db.collection(f.replace(/\.json$/, '')).insertMany(docs, { ordered: true })
  }
}

/** Mật khẩu thử của 4 tài khoản seed — chỉ cho database test/máy chủ thử (dữ liệu tạm, xóa khi tắt). */
export const TEST_PASSWORDS: Record<string, string> = {
  chu_cua_hang: 'Chu-cua-hang-2026',
  quan_ly: 'Quan-ly-cua-hang-2026',
  thu_ngan_1: 'Thu-ngan-quay-2026',
  thu_kho: 'Thu-kho-hang-2026',
}

export async function setTestPasswords(db: Db, mustChange: readonly string[] = []): Promise<void> {
  for (const [tenDangNhap, matKhau] of Object.entries(TEST_PASSWORDS)) {
    await db.collection('Nguoi_dung').updateOne(
      { tenDangNhap },
      {
        $set: {
          matKhauHash: await hash(matKhau),
          batBuocDoiMatKhau: mustChange.includes(tenDangNhap),
          trangThai: 'HOAT_DONG',
        },
      },
    )
  }
}
