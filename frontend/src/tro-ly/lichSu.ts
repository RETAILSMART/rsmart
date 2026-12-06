/**
 * Lịch sử trò chuyện của Trợ lý RSMart — CHỈ trên trình duyệt (sessionStorage của tab): không ghi máy chủ, không vào
 * MongoDB. Gắn với người đăng nhập (đổi người → lịch sử cũ bị bỏ), tối đa 50 tin, xóa khi đăng xuất.
 */
import type { TraLoi, TriNho } from './types.ts'

const KHOA = 'rsmart.troLy.v1'
export const TOI_DA_TIN = 50

export interface TinNhan {
  id: string
  tu: 'nguoi' | 'tro-ly'
  /** Tin của người dùng. */
  noiDung?: string
  /** Tin của trợ lý. */
  traLoi?: TraLoi
}

export interface LichSu {
  maNguoiDung: string
  tin: TinNhan[]
  triNho: TriNho
}

const kho = (): Storage | undefined => {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage
  } catch {
    return undefined
  }
}

export function docLichSu(maNguoiDung: string): LichSu {
  const rong: LichSu = { maNguoiDung, tin: [], triNho: {} }
  try {
    const raw = kho()?.getItem(KHOA)
    if (!raw) return rong
    const ls = JSON.parse(raw) as LichSu
    if (ls.maNguoiDung !== maNguoiDung || !Array.isArray(ls.tin)) return rong
    return { maNguoiDung, tin: ls.tin.slice(-TOI_DA_TIN), triNho: ls.triNho ?? {} }
  } catch {
    return rong
  }
}

export function ghiLichSu(ls: LichSu): void {
  try {
    kho()?.setItem(KHOA, JSON.stringify({ ...ls, tin: ls.tin.slice(-TOI_DA_TIN) }))
  } catch {
    // đầy bộ nhớ / chế độ riêng tư: bỏ qua, trò chuyện vẫn chạy trong bộ nhớ
  }
}

export function xoaLichSu(): void {
  try {
    kho()?.removeItem(KHOA)
  } catch {
    // bỏ qua
  }
}
