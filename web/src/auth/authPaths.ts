/** Đường dẫn quay lại sau khi đăng nhập: chỉ nhận đường dẫn nội bộ ("/…", không "//…") — chống chuyển hướng ra trang lạ. */
export function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/'
  if (raw.startsWith('/dang-nhap') || raw.startsWith('/doi-mat-khau')) return '/'
  return raw
}

export function loginPath(next: string): string {
  return next === '/' ? '/dang-nhap' : `/dang-nhap?tiepTheo=${encodeURIComponent(next)}`
}
