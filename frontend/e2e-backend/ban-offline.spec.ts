/**
 * Phase 5 · B6 trên trình duyệt + backend thật: POS mất mạng giữa ca (context.setOffline) →
 * - tìm / quét hàng trên danh mục đã tải về máy, chọn khách bị khóa, bán 2 hóa đơn (mã tạm TAM0001, TAM0002);
 * - trong lúc đó máy khác bán gần hết hàng (giả bằng API) → khi có mạng lại TAM0001 thiếu tồn: máy chủ tự kiểm kê thừa
 *   rồi ghi hóa đơn kèm lưu ý; TAM0002 (hàng chỉ còn lô hết hạn) bị từ chối → "Cần xử lý";
 * - kết ca bị chặn tới khi xử lý xong (Bỏ hóa đơn cần xử lý); danh sách hóa đơn gắn nhãn Offline.
 */
import { expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc } from '../e2e/batDau.ts'

const SHOTS = 'screenshots'

test('bán khi mất mạng: hóa đơn tạm, tự gửi khi có mạng, tự kiểm kê thừa, cần xử lý, chặn kết ca', async ({
  page,
  context,
}) => {
  await batDauTuDuLieuGoc(page, test.info(), { tenDangNhap: 'thu_ngan_1' })
  await page.goto('/ban-hang')
  await page.getByLabel('Tiền đầu ca').fill('500000')
  await page.getByRole('button', { name: 'Mở ca' }).click()
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  await expect(search).toBeVisible()
  // Danh mục hàng đã tải về máy (để tìm hàng khi mất mạng)
  await page.waitForFunction(
    () => (window.localStorage.getItem('rsmart.pos.danhMuc.v1')?.length ?? 0) > 100_000,
  )

  // Máy POS khác bán 60/61 gói SP000001 (thẳng qua API, cùng ca của thu ngân này)
  const other = await page.request.post('/api/v1/hoa-don', {
    data: {
      idempotencyKey: 'may-pos-khac-000001',
      maKhachHang: null,
      chiTiet: [
        { maSKU: 'SP000001', maDonVi: 'GOI', soLuong: '60', donGia: 22_000, giamGiaDong: 0, lo: null },
      ],
      giamGiaHoaDon: 0,
      thanhToan: [{ phuongThuc: 'TIEN_MAT', soTien: 1_320_000, maGiaoDich: null }],
      tienKhachDua: null,
      xacNhanDoTuoi: false,
      ghiChu: null,
    },
  })
  expect(other.status(), await other.text()).toBe(201)

  await context.setOffline(true)
  await expect(page.getByText('Mất kết nối máy chủ — đang bán offline')).toBeVisible()
  await expect(page.getByRole('button', { name: /Khách hàng: khách lẻ/ })).toBeDisabled()

  // Hóa đơn 1: 3 gói SP000001 (máy POS còn thấy 61 gói), quét mã trên danh mục trong máy
  for (let i = 0; i < 3; i++) {
    await search.fill('SP000001')
    await search.press('Enter')
    await expect(page.getByLabel('Khách cần trả')).toHaveText(
      new RegExp(`${(22 * (i + 1)).toLocaleString('vi-VN')}\\.000`),
    )
  }
  await page.getByRole('button', { name: 'Thanh toán (F9)' }).click()
  await expect(page.getByText('Đang mất mạng — bán offline')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/b6-01-thanh-toan-offline.png` })
  await page.getByRole('button', { name: /Hoàn tất thanh toán/ }).click()
  await expect(page.getByText('Đã lưu hóa đơn offline TAM0001')).toBeVisible()
  await expect(page.getByLabel('Hóa đơn TAM0001').getByText(/Bán khi mất mạng — mã tạm/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1) // cửa sổ thanh toán đã đóng hẳn
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/b6-02-hoa-don-tam.png` })
  await page.getByRole('button', { name: /Đóng \(Esc\)/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Hóa đơn 2: SP000003 — trên máy chủ chỉ còn lô hết hạn → khi gửi sẽ bị từ chối
  await search.fill('SP000003')
  await search.press('Enter')
  await expect(page.locator('.rs-pos').getByText('SP000003').first()).toBeVisible()
  await page.getByRole('button', { name: 'Thanh toán (F9)' }).click()
  await page.getByRole('button', { name: /Hoàn tất thanh toán/ }).click()
  await expect(page.getByText('Đã lưu hóa đơn offline TAM0002')).toBeVisible()
  await page.getByRole('button', { name: /Đóng \(Esc\)/ }).click()
  await expect(page.getByText(/2 hóa đơn chờ gửi/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/b6-03-banner-offline.png` })

  // Có mạng lại → tự gửi: TAM0001 ghi được (tự kiểm kê thừa), TAM0002 cần xử lý
  await context.setOffline(false)
  await expect(page.getByText('Đã ghi 1 hóa đơn bán offline vào hệ thống')).toBeVisible()
  const note = page.getByRole('dialog').filter({ hasText: 'Lưu ý sau khi gửi hóa đơn offline' })
  await expect(note).toContainText(
    /HD000002 \(TAM0001\): .*thiếu 2 khi gửi hóa đơn offline — đã tự ghi phiếu kiểm kho KK000001/,
  )
  await note.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByText(/0 hóa đơn chờ gửi · 1 hóa đơn cần xử lý/)).toBeVisible()

  // Kết ca bị chặn khi còn hóa đơn offline
  await page.goto('/ban-hang/ket-ca')
  await expect(page.getByText('Còn 1 hóa đơn bán offline chưa ghi vào ca')).toBeVisible()
  await page.getByLabel('Tiền mặt đếm thực tế').fill('500000')
  await expect(page.locator('.rs-doc-summary').getByRole('button', { name: /Kết ca$/ })).toBeDisabled()

  // Xử lý: xem danh sách → Bỏ hóa đơn cần xử lý
  await page.goto('/ban-hang')
  await page.getByRole('button', { name: 'Xem hóa đơn offline' }).click()
  const drawer = page.getByRole('dialog').filter({ hasText: 'Hóa đơn bán offline' })
  await expect(drawer.getByText('Cần xử lý', { exact: true })).toBeVisible()
  await expect(drawer.getByRole('row', { name: /TAM0001 HD000002/ })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/b6-04-hoa-don-can-xu-ly.png` })
  await drawer.getByRole('button', { name: 'Bỏ' }).click()
  await page
    .getByRole('dialog')
    .filter({ hasText: 'Bỏ hóa đơn TAM0002?' })
    .getByRole('button', { name: 'Bỏ hóa đơn' })
    .click()
  await expect(drawer.getByText('Không còn hóa đơn nào chờ gửi')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Xem hóa đơn offline')).toHaveCount(0)

  // Danh sách hóa đơn: hóa đơn offline có nhãn
  await page.goto('/giao-dich/hoa-don')
  await expect(page.getByRole('row', { name: /HD000002.*Offline/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /HD000001/ })).not.toContainText('Offline')
})
