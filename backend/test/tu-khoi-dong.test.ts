/**
 * Máy chủ tự bật khi đăng nhập Mac (chủ dự án chốt 18/11/2026):
 * - hẹn giờ theo GIỜ THỰC: máy ngủ qua giờ chạy → thức dậy chạy một lần (ngủ nhiều đêm cũng một lần), không trễ theo
 *   thời gian ngủ; khởi động lại sau khi lỡ giờ → chạy bù (sao lưu: bản mới nhất > 24 giờ; AI: chưa chạy từ 02:00 gần nhất);
 * - file cấu hình LaunchAgent hợp lệ (plutil), chỉ chạy lại khi thoát lỗi, giữ máy thức, không chạy bằng root.
 */
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { aiDaChayTu, createAiRunner } from '../src/aiRunner.ts'
import { canSaoLuuBu } from '../src/backup.ts'
import { previousRunAt, startDailyJob } from '../src/lichHangNgay.ts'
import { LABEL_MAY_CHU, LABEL_MONGO, mayChuPlist, mongoPlist } from '../src/tuKhoiDong.ts'

/** Đồng hồ giả + nhịp gọi tay (không dùng bộ hẹn giờ thật). */
function clock(iso: string) {
  let t = Date.parse(iso)
  return { now: () => new Date(t), set: (s: string) => void (t = Date.parse(s)), every: () => () => {} }
}

describe('Việc hằng ngày theo giờ thực', () => {
  it('chạy đúng giờ (01:30 giờ VN), rồi hẹn sang ngày sau', () => {
    const c = clock('2026-11-18T10:00:00Z') // 17:00 VN 18/11
    const runs: string[] = []
    const job = startDailyJob({ schedule: '01:30', now: c.now, every: c.every, run: (l) => runs.push(l) })
    expect(job.nextAt()).toBe('2026-11-18T18:30:00.000Z') // 01:30 VN 19/11
    c.set('2026-11-18T18:29:30Z')
    job.tick()
    expect(runs).toEqual([])
    c.set('2026-11-18T18:30:05Z')
    job.tick()
    job.tick()
    expect(runs).toEqual(['DUNG_GIO'])
    expect(job.nextAt()).toBe('2026-11-19T18:30:00.000Z')
  })

  it('máy ngủ qua giờ chạy (kể cả nhiều đêm) → thức dậy chạy MỘT lần, hẹn tiếp theo giờ thực', () => {
    const c = clock('2026-11-18T10:00:00Z')
    const runs: string[] = []
    const job = startDailyJob({ schedule: '01:30', now: c.now, every: c.every, run: (l) => runs.push(l) })
    c.set('2026-11-21T02:00:00Z') // thức dậy 09:00 VN 21/11 — đã qua 3 lần 01:30
    job.tick()
    job.tick()
    expect(runs).toEqual(['DUNG_GIO'])
    expect(job.nextAt()).toBe('2026-11-21T18:30:00.000Z')
  })

  it('khởi động: lỡ giờ chạy thì chạy bù ngay một lần; lỗi khi kiểm thì không chạy bù', () => {
    const c = clock('2026-11-18T02:00:00Z')
    const runs: string[] = []
    startDailyJob({
      schedule: '02:00',
      now: c.now,
      every: c.every,
      canChayBu: () => true,
      run: (l) => runs.push(l),
    })
    startDailyJob({
      schedule: '02:00',
      now: c.now,
      every: c.every,
      canChayBu: () => false,
      run: (l) => runs.push(l),
    })
    const logs: string[] = []
    startDailyJob({
      schedule: '02:00',
      now: c.now,
      every: c.every,
      canChayBu: () => {
        throw new Error('hỏng')
      },
      run: (l) => runs.push(l),
      log: (m) => logs.push(m),
    })
    expect(runs).toEqual(['CHAY_BU'])
    expect(logs[0]).toContain('hỏng')
    expect(previousRunAt('02:00', c.now()).toISOString()).toBe('2026-11-17T19:00:00.000Z') // 02:00 VN 18/11
  })
})

describe('Chạy bù sao lưu / AI', () => {
  it('sao lưu: chưa có bản nào hoặc bản mới nhất cũ hơn 24 giờ', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rsmart-bu-'))
    const now = new Date('2026-11-18T03:00:00Z') // 10:00 VN 18/11
    expect(canSaoLuuBu(dir, now)).toBe(true)
    writeFileSync(path.join(dir, 'rsmart_20261117T0130.rsmb'), 'x') // 01:30 VN 17/11 = 32,5 giờ trước
    expect(canSaoLuuBu(dir, now)).toBe(true)
    writeFileSync(path.join(dir, 'rsmart_20261117T1800.rsmb'), 'x') // "Sao lưu ngay" 18:00 VN 17/11 = 16 giờ trước
    expect(canSaoLuuBu(dir, now)).toBe(false)
  })

  it('AI: chưa chạy kể từ 02:00 gần nhất → chạy bù khi máy chủ khởi động (thứ Hai thêm huấn luyện lại)', () => {
    const out = mkdtempSync(path.join(tmpdir(), 'rsmart-ai-bu-'))
    const since = new Date('2026-11-15T19:00:00Z') // 02:00 VN thứ Hai 16/11
    expect(aiDaChayTu(out, since)).toBe(false)
    writeFileSync(
      path.join(out, 'export_status.json'),
      JSON.stringify({ startedAt: '2026-11-15T18:59:00+00:00' }),
    )
    expect(aiDaChayTu(out, since)).toBe(false)

    const calls: string[][] = []
    const children: EventEmitter[] = []
    const r = createAiRunner({
      rootDir: '/x',
      python: 'py',
      aiOutputDir: out,
      schedule: '02:00',
      now: () => new Date('2026-11-16T01:00:00Z'), // 08:00 VN thứ Hai — máy vừa bật
      every: () => () => {},
      spawnFn: (_c, args) => {
        calls.push(args)
        const ch = Object.assign(new EventEmitter(), {
          stdout: new EventEmitter(),
          stderr: new EventEmitter(),
        })
        children.push(ch)
        return ch as never
      },
    })
    expect(calls).toHaveLength(1) // chạy bù ngay
    expect(r.status()).toMatchObject({
      dangChay: true,
      nguoiChay: 'HE_THONG',
      lanChayTiepTheo: '2026-11-16T19:00:00.000Z',
    })
    children[0]?.emit('close', 0)
    expect(calls[1]?.[0]).toContain('retrain_real.py') // thứ Hai
    r.stop()

    writeFileSync(
      path.join(out, 'export_status.json'),
      JSON.stringify({ startedAt: '2026-11-15T19:05:00+00:00' }),
    )
    expect(aiDaChayTu(out, since)).toBe(true)
  })
})

describe('Cấu hình LaunchAgent', () => {
  const p = {
    root: '/Users/a/retailsmart',
    node: '/opt/homebrew/bin/node',
    mongod: '/opt/homebrew/bin/mongod',
    mongoHome: '/Users/a/.rsmart/mongodb',
    logDir: '/Users/a/Library/Logs/RSMart',
    launchAgentsDir: '/Users/a/Library/LaunchAgents',
  }

  it('nội dung: nhãn riêng, chạy khi đăng nhập, chạy lại chỉ khi thoát lỗi, giữ máy thức, không có UserName (không root)', () => {
    const m = mongoPlist(p)
    const s = mayChuPlist(p)
    expect(m).toContain(`<string>${LABEL_MONGO}</string>`)
    expect(s).toContain(`<string>${LABEL_MAY_CHU}</string>`)
    for (const x of [m, s]) {
      expect(x).toContain('<key>RunAtLoad</key>\n  <true/>')
      expect(x).toMatch(/<key>SuccessfulExit<\/key>\s*<false\/>/)
      expect(x).not.toContain('UserName')
      expect(x).not.toContain('com.retailsmart') // không đụng hệ thống cũ
    }
    expect(m).toContain('/Users/a/.rsmart/mongodb/mongod.conf')
    expect(m).toContain('/Users/a/.rsmart/mongodb/mongod.pid')
    // launchd mặc định 256 file → MongoDB "Too many open files" khi khôi phục (diễn tập 18/11/2026)
    expect(m).toMatch(
      /<key>SoftResourceLimits<\/key>\s*<dict>\s*<key>NumberOfFiles<\/key>\s*<integer>10240<\/integer>/,
    )
    expect(m).toMatch(
      /<key>HardResourceLimits<\/key>\s*<dict>\s*<key>NumberOfFiles<\/key>\s*<integer>10240<\/integer>/,
    )
    expect(s).toContain('<string>/Users/a/retailsmart/backend</string>')
    expect(s).toMatch(/<key>RSMART_GIU_THUC<\/key>\s*<string>true<\/string>/)
    expect(s).toMatch(/<key>PATH<\/key>\s*<string>\/opt\/homebrew\/bin:/)
    expect(s).not.toMatch(/mongodb:\/\//) // không có chuỗi kết nối trong file cấu hình
  })

  it.runIf(process.platform === 'darwin')('plutil -lint: hai file hợp lệ', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rsmart-plist-'))
    for (const [name, xml] of [
      ['m.plist', mongoPlist({ ...p, mongoHome: '/a & b/<x>' })],
      ['s.plist', mayChuPlist(p)],
    ] as const) {
      const f = path.join(dir, name)
      writeFileSync(f, xml)
      const r = spawnSync('/usr/bin/plutil', ['-lint', f], { encoding: 'utf8' })
      expect(r.status, r.stdout + r.stderr).toBe(0)
    }
  })
})
