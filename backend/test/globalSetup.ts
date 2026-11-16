/**
 * Một replica set MongoDB tạm cho cả lượt test (giao dịch cần replica set). Dùng mongod đã cài trên máy
 * (MONGOMS_SYSTEM_BINARY, mặc định Homebrew) → không tải gì từ Internet. Mỗi file test tạo database riêng từ seed.
 */
import { existsSync } from 'node:fs'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import type { TestProject } from 'vitest/node'

let replSet: MongoMemoryReplSet | undefined

export default async function setup(project: TestProject) {
  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY ?? '/opt/homebrew/bin/mongod'
  if (!existsSync(systemBinary))
    throw new Error(`Không thấy mongod tại ${systemBinary} — đặt MONGOMS_SYSTEM_BINARY trỏ tới mongod ≥ 8`)
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    binary: { systemBinary },
  })
  project.provide('mongoUri', replSet.getUri())
  return async () => {
    await replSet?.stop()
  }
}

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string
  }
}
