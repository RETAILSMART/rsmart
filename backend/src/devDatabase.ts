/**
 * Database dùng cho test và máy chủ thử: tạo collection kèm $jsonSchema validator + index (database/schema — cùng cách
 * apply_schema.js), nạp database/seed (EJSON), đặt mật khẩu thử cho 4 tài khoản seed. KHÔNG dùng cho database thật
 * (database thật khởi tạo bằng ./database/scripts/init_db.sh, mật khẩu do chủ cửa hàng đặt bằng tai-khoan:dat-mat-khau).
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { hash } from '@node-rs/argon2'
import { BSON, type Db } from 'mongodb'
import { buildDemoCustomers } from '../../web/scripts/demo-customers.ts'
import { loadSchemas, toBson } from './bson.ts'
import { ROOT_DIR } from './config.ts'
import { TEST_PASSWORDS } from './testAccounts.ts'

export { TEST_PASSWORDS }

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

/**
 * ~300 khách hàng MÔ PHỎNG giống hệt dữ liệu demo của web (web/scripts/demo-customers.ts, seed cố định; database/seed
 * có 0 khách — DATA_MODEL D12). Bộ đếm KH tiếp nối như web/scripts/fixtures-lib.ts → máy chủ thử và test đối chiếu có
 * cùng dữ liệu với bản demo. Không dùng cho database thật.
 */
export async function loadDemoCustomers(db: Db): Promise<number> {
  const schema = loadSchemas().get('Khach_hang')
  if (!schema) throw new Error('Thiếu schema Khach_hang')
  const docs = buildDemoCustomers().map((d) => toBson(d, schema) as Record<string, unknown>)
  if (await db.collection('Khach_hang').countDocuments()) throw new Error('Khach_hang đã có dữ liệu')
  await db.collection('Khach_hang').insertMany(docs)
  await db.collection('Bo_dem').updateOne({ _id: 'KH' as never }, { $max: { giaTri: docs.length } })
  return docs.length
}
