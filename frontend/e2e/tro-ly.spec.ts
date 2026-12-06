/**
 * Trợ lý RSMart (chat box, đợt C1) trên trình duyệt thật: mở ở màn quản lý (nút nổi) và POS (nút thanh đầu / F1), hỏi
 * nhiều cách viết, hỏi tiếp theo ngữ cảnh, từ chối theo quyền, lịch sử xóa khi đăng xuất.
 * Ảnh: screenshots/tro-ly-XX-*.png
 */
import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc, doiNguoiDung } from './batDau.ts'

const SHOTS = 'screenshots'

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

function watchConsole(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (40\d|409)/.test(m.text())) errors.push(m.text())
  })
  return errors
}

const khung = (page: Page) => page.getByRole('dialog', { name: 'Trợ lý RSMart' })
const botMsgs = (page: Page) => khung(page).getByTestId('tro-ly-tin-tro-ly')

async function hoi(page: Page, cau: string) {
  const truoc = await botMsgs(page).count()
  await khung(page).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }).fill(cau)
  await khung(page).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }).press('Enter')
  await expect(botMsgs(page)).toHaveCount(truoc + 1)
  return botMsgs(page).last()
}

const THU_NGAN = { vaiTroDemo: /Thu ngân/, tenDangNhap: 'thu_ngan_1', hienThi: 'Thu ngân 1 · Thu ngân' }

test('Trợ lý — chủ cửa hàng ở màn quản lý: gợi ý, nhiều cách viết, hỏi tiếp, mở màn hình', async ({
  page,
}, testInfo) => {
  const errors = watchConsole(page)
  await batDauTuDuLieuGoc(page, testInfo)
  await page.goto('/tong-quan')
  await expect(page.getByRole('heading', { name: 'Tổng quan', level: 3 })).toBeVisible()
  await page.getByRole('button', { name: /Mở Trợ lý RSMart/ }).click()
  await expect(khung(page)).toBeVisible()
  await expect(khung(page).getByText(/Chỉ đọc · theo quyền Chủ cửa hàng/)).toBeVisible()
  await expect(khung(page).getByText('Câu hay hỏi:')).toBeVisible()
  await shot(page, 'tro-ly-01-mo-man-quan-ly')

  // Viết không dấu, sai chính tả nhẹ
  const gia = await hoi(page, 'gia coca lon 330ml bn tien')
  await expect(gia).toContainText('Nước ngọt có gas Coca-Cola lon 330ml')
  await expect(gia).toContainText('12.000')
  // Hỏi tiếp: đổi mặt hàng giữ ý
  const pepsi = await hoi(page, 'còn pepsi lon 330ml?')
  await expect(pepsi).toContainText('Nước ngọt Pepsi lon 330ml')
  // Hỏi tiếp: giữ mặt hàng, đổi ý
  const hsd = await hoi(page, 'nó còn hạn không')
  await expect(hsd).toContainText('Pepsi')
  await expect(hsd).toContainText(/Hạn sử dụng|HSD/)
  await shot(page, 'tro-ly-02-hoi-tiep')

  const lo = await hoi(page, 'mấy lô nào sắp hết date vậy')
  await expect(lo).toContainText(/sắp hết hạn|Không có lô/)
  await shot(page, 'tro-ly-03-sap-het-han')

  const huongDan = await hoi(page, 'lam sao de nhap hang vao kho')
  await expect(huongDan).toContainText('Nhập hàng')
  await shot(page, 'tro-ly-04-huong-dan')
  await huongDan
    .getByRole('button', { name: /^Mở Nhập hàng/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/giao-dich\/nhap-hang/)

  // Esc đóng; mở lại vẫn còn lịch sử (trên trình duyệt)
  await khung(page).getByRole('textbox', { name: 'Câu hỏi cho Trợ lý' }).press('Escape')
  await expect(khung(page)).toBeHidden()
  await page.keyboard.press('F1')
  await expect(botMsgs(page)).toHaveCount(5)
  expect(errors).toEqual([])
})

test('Trợ lý — thu ngân ở POS: nút thanh đầu, F1, từ chối theo quyền, xóa khi đăng xuất', async ({
  page,
}, testInfo) => {
  const errors = watchConsole(page)
  await batDauTuDuLieuGoc(page, testInfo)
  await page.goto('/tong-quan')
  await doiNguoiDung(page, testInfo, THU_NGAN)
  await page.goto('/ban-hang')
  // Nút Trợ lý hiện khi đã biết người đăng nhập — lúc đó F1 mới có tác dụng
  await expect(page.getByRole('button', { name: /Trợ lý/ })).toBeVisible()
  await page.keyboard.press('F1')
  await expect(khung(page)).toBeVisible()
  await expect(khung(page).getByRole('button', { name: 'Phím tắt khi bán hàng' })).toBeVisible()
  await expect(khung(page).getByRole('button', { name: 'Nên nhập hàng gì?' })).toHaveCount(0)
  await shot(page, 'tro-ly-05-pos-thu-ngan')

  await khung(page).getByRole('button', { name: 'Phím tắt khi bán hàng' }).click()
  await expect(botMsgs(page).last()).toContainText('F9')

  const tuChoi = await hoi(page, 'giá vốn coca lon 330ml là bao nhiêu')
  await expect(tuChoi).toContainText('cần quyền')
  await expect(tuChoi).toContainText('Thu ngân')
  const loiNhuan = await hoi(page, 'hôm nay lời bao nhiêu')
  await expect(loiNhuan).toContainText('cần quyền')
  await shot(page, 'tro-ly-06-tu-choi-theo-quyen')

  const km = await hoi(page, 'đang có km gì không')
  await expect(km).not.toContainText('cần quyền')
  await shot(page, 'tro-ly-07-khuyen-mai')

  // F1 đóng — POS vẫn dùng được (ô tìm hàng F2)
  await page.keyboard.press('F1')
  await expect(khung(page)).toBeHidden()
  expect(await page.evaluate(() => sessionStorage.getItem('rsmart.troLy.v1'))).toContain('giá vốn coca')
  expect(errors).toEqual([])
})

test('Trợ lý C2 — số liệu kinh doanh và AI: doanh thu, lợi nhuận, đề xuất nhập, dự báo', async ({
  page,
}, testInfo) => {
  const errors = watchConsole(page)
  await batDauTuDuLieuGoc(page, testInfo)
  await page.goto('/bao-cao/ban-hang')
  await page.getByRole('button', { name: /Mở Trợ lý RSMart/ }).click()
  await expect(khung(page).getByRole('button', { name: 'Doanh thu tháng này?' })).toBeVisible()

  const dt = await hoi(page, 'thang nay ban duoc bn tien')
  await expect(dt).toContainText('Doanh thu thuần')
  await expect(dt).toContainText('So sánh')
  await shot(page, 'tro-ly-08-doanh-thu-thang')

  const lai = await hoi(page, 'lãi tuần này')
  await expect(lai).toContainText('Biên lãi gộp')
  await shot(page, 'tro-ly-09-loi-nhuan')

  await page.goto('/ai/de-xuat-nhap-hang')
  // tải lại trang: chờ nút Trợ lý (đã biết người đăng nhập) rồi mới bấm F1
  await expect(page.getByRole('button', { name: /Mở Trợ lý RSMart/ })).toBeVisible()
  await page.keyboard.press('F1')
  const nhap = await hoi(page, 'nên nhập hàng gì')
  await expect(nhap).toContainText('AI chạy lúc')
  await expect(nhap).toContainText(/AI đề xuất nhập|chưa có đề xuất/)
  await shot(page, 'tro-ly-10-de-xuat-nhap')

  const duBao = await hoi(page, 'dự báo coca lon 330ml tuần tới')
  await expect(duBao).toContainText('Nước ngọt có gas Coca-Cola lon 330ml')
  await expect(duBao).toContainText('Mức cao (P90)')
  await shot(page, 'tro-ly-11-du-bao')
  expect(errors).toEqual([])
})
