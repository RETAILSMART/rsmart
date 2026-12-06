/**
 * Lưu / xóa khóa Claude API (ANTHROPIC_API_KEY) trong file môi trường của máy chủ (backend/.env.local hoặc deploy/.env),
 * quyền 600. Không in khóa ra màn hình hay log (INV-14).
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

export const BIEN_KHOA = 'ANTHROPIC_API_KEY'

/** Ghi (khoa ≠ null) hoặc xóa (khoa = null) dòng ANTHROPIC_API_KEY, giữ nguyên các dòng khác. */
export function ghiKhoaClaude(file: string, khoa: string | null): void {
  const cu = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : []
  const giu = cu.filter((d) => !d.trim().startsWith(`${BIEN_KHOA}=`) && !d.includes('Khóa Claude API'))
  while (giu.length && giu.at(-1)?.trim() === '') giu.pop()
  if (khoa)
    giu.push('# Khóa Claude API cho Trợ lý RSMart (C3) — KHÔNG commit, KHÔNG chia sẻ', `${BIEN_KHOA}=${khoa}`)
  writeFileSync(file, giu.length ? `${giu.join('\n')}\n` : '')
  chmodSync(file, 0o600)
}

/** Kiểm dạng khóa (không gọi mạng): một dòng, không khoảng trắng, đủ dài. */
export const khoaHopLe = (khoa: string): boolean => /^[A-Za-z0-9_\-]{20,300}$/.test(khoa)
