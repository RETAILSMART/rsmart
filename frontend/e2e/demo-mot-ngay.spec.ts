/**
 * Phase 3 · 3.1 — Kịch bản demo "Một ngày ở cửa hàng" (plan.md Phụ lục C), chạy trọn trên prototype bằng trình duyệt
 * thật, đổi vai trò như người dùng thật (Chủ cửa hàng / Thu ngân), và đối chiếu chéo số liệu giữa các màn hình.
 * Ảnh chụp từng bước: screenshots/demo-XX-*.png (bộ ảnh cho docs/screens/).
 */
import { type Page, expect, test } from '@playwright/test'
import { batDauTuDuLieuGoc, doiNguoiDung } from './batDau.ts'

const SHOTS = 'screenshots'
test.setTimeout(420_000)

function watchConsole(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (40\d|409)/.test(m.text())) errors.push(m.text())
  })
  return errors
}

const money = (text: string | null) => Number((text ?? '').replace(/[^\d-]/g, ''))
const vnd = (n: number) => `${n.toLocaleString('vi-VN')} ₫`

async function shot(page: Page, name: string, fullPage = false) {
  await page.waitForTimeout(400) // chờ hiệu ứng (mở cửa sổ, vòng tải) kết thúc
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage })
}

/** Tồn kho (đơn vị cơ bản, dạng hiển thị) trên tab "Tồn kho & lô" của trang hàng hóa. */
async function stockText(page: Page, maSKU: string): Promise<string> {
  await page.goto(`/hang-hoa/${maSKU}`)
  await page.getByRole('tab', { name: /Tồn kho & lô/ }).click()
  const tile = page.getByText('Tồn kho', { exact: true }).locator('..')
  await expect(tile).toBeVisible()
  return ((await tile.locator('.rs-num').textContent()) ?? '').trim()
}

/** Bản demo: đổi vai trò ở menu; backend thật: đăng nhập tài khoản tương ứng (e2e/batDau.ts). */
const THU_NGAN = { vaiTroDemo: /Thu ngân/, tenDangNhap: 'thu_ngan_1', hienThi: 'Thu ngân 1 · Thu ngân' }
const CHU = {
  vaiTroDemo: /Chủ cửa hàng/,
  tenDangNhap: 'chu_cua_hang',
  hienThi: 'Chủ cửa hàng · Chủ cửa hàng',
}
const switchRole = (page: Page, ai: typeof THU_NGAN) => doiNguoiDung(page, test.info(), ai)

/** Bán một hóa đơn ở POS: thêm hàng (mã / mã vạch + Enter, số lượng), thanh toán theo cách chọn. */
async function sell(
  page: Page,
  items: Array<{ code: string; name: string; qty?: string }>,
  pay: 'TIEN_MAT' | 'CHUYEN_KHOAN' | 'KET_HOP_THE',
): Promise<{ ma: string; tong: number }> {
  const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
  for (const it of items) {
    await search.fill(it.code)
    await search.press('Enter')
    await expect(page.getByLabel(`Số lượng ${it.name}`)).toBeVisible()
    if (it.qty) {
      await page.getByLabel(`Số lượng ${it.name}`).fill(it.qty)
      await page.getByLabel(`Số lượng ${it.name}`).press('Tab')
    }
  }
  const tong = money(await page.getByLabel('Khách cần trả').textContent())
  await page.keyboard.press('F9')
  const dialog = page.getByRole('dialog')
  if (pay === 'TIEN_MAT') {
    await dialog.getByLabel('Tiền khách đưa').fill(String(Math.ceil(tong / 10_000) * 10_000))
  } else if (pay === 'CHUYEN_KHOAN') {
    await dialog.getByText('Chuyển khoản', { exact: true }).click()
    await expect(dialog.getByText('QR minh họa — KHÔNG phải mã chuyển tiền thật')).toBeVisible()
  } else {
    await dialog.getByText('Kết hợp', { exact: true }).click()
    await dialog.getByText('Thẻ', { exact: true }).last().click()
  }
  // Mã hóa đơn lấy từ phản hồi của chính lần thanh toán này (thông báo của hóa đơn trước có thể còn hiện)
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/hoa-don') && r.request().method() === 'POST'),
    dialog.getByRole('button', { name: /Hoàn tất thanh toán/ }).click(),
  ])
  const ma = ((await res.json()) as { data: { maHoaDon: string } }).data.maHoaDon
  await expect(page.getByText(`Đã thanh toán ${ma}`).first()).toBeVisible()
  await page.getByRole('button', { name: 'Đóng (Esc)' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0) // cửa sổ thanh toán đóng hẳn (backend phản hồi chậm hơn demo)
  await expect(page.getByLabel('Khách cần trả')).toHaveText('0 ₫')
  return { ma, tong }
}

/** Dữ liệu demo gốc, "hôm nay" cố định 13/11/2026 (e2e/batDau.ts). */
test.beforeEach(async ({ page }, testInfo) => {
  await batDauTuDuLieuGoc(page, testInfo)
})

test('Phụ lục C — Một ngày ở cửa hàng: 11 bước, số liệu các màn hình không mâu thuẫn', async ({ page }) => {
  const errors = watchConsole(page)
  const ngay = await page.evaluate(() =>
    new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }),
  )

  await test.step('1 · 07:00 Quản lý xem Tổng quan: cảnh báo hết hàng, lô sắp hết hạn, việc AI chờ duyệt', async () => {
    await page.goto('/tong-quan')
    await expect(page.getByText('Việc AI cần bạn duyệt')).toBeVisible()
    await expect(page.getByTestId('kpi-soDon')).toHaveText('0')
    await shot(page, 'demo-01-tong-quan-dau-ngay', true)
  })

  await test.step('chuẩn bị · Quản lý kích hoạt KM "Giảm 10% bánh kẹo"', async () => {
    await page.goto('/khuyen-mai/tao-moi')
    await page.getByLabel('Tên khuyến mại').fill('Giảm 10% bánh kẹo')
    await page.getByLabel('Phần trăm giảm').fill('10')
    await page.getByLabel('Nhóm hàng áp dụng').click()
    await page.keyboard.type('Bánh kẹo')
    await page
      .locator('.ant-select-tree-node-content-wrapper', { hasText: 'Bánh kẹo & Đồ ăn vặt' })
      .first()
      .click()
    await page.keyboard.press('Escape')
    await expect(page.getByText(/Mọi mặt hàng giữ biên ≥ 5%/)).toBeVisible()
    await page.getByRole('button', { name: /Lưu & kích hoạt/ }).click()
    await page.getByRole('button', { name: 'Kích hoạt', exact: true }).click()
    await expect(page.getByText(/Đã kích hoạt KM_CH001_035/)).toBeVisible()
  })

  await test.step('2 · AI → Đề xuất nhập hàng: sửa SL 1 dòng, duyệt nhóm NCC sữa → Đặt hàng nhập nháp', async () => {
    await page.goto('/ai/de-xuat-nhap-hang')
    const card = page.locator('.ant-card', { hasText: 'Nhà phân phối Sữa – NCC021' })
    await expect(card).toBeVisible()
    await card.locator('thead input[type="checkbox"]').check()
    const qty = card.getByLabel('Số lượng đặt Sữa chua uống Betagen hương cam chai 300ml')
    await qty.fill('24')
    await qty.press('Tab')
    await card.scrollIntoViewIfNeeded()
    await shot(page, 'demo-02-ai-de-xuat-nhap-ncc-sua')
    await page.getByRole('button', { name: /Duyệt & tạo đơn nháp/ }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Duyệt & tạo đơn nháp/ })
      .click()
    await expect(page.getByText('Đã tạo đơn đặt hàng nhập nháp')).toBeVisible()
    await page.getByRole('link', { name: 'DHN000001' }).first().click()
    await expect(page).toHaveURL(/dat-hang-nhap\/DHN000001$/)
    await expect(page.getByText('Sữa chua uống Betagen hương cam chai 300ml')).toBeVisible()
  })

  let tonBetagenTruoc = 0
  await test.step('3 · 08:00 Hàng về: gửi đơn → nhập hàng từ đơn, nhập HSD từng lô → tồn & giá vốn BQ đổi', async () => {
    tonBetagenTruoc = money(await stockText(page, 'SP000644'))
    await page.goto('/giao-dich/dat-hang-nhap/DHN000001')
    await page.getByRole('button', { name: 'Gửi nhà cung cấp' }).click()
    await page.getByRole('button', { name: 'Gửi đơn', exact: true }).click()
    await page.getByRole('button', { name: 'Nhập hàng từ đơn này' }).click()
    await expect(page.getByText(/Nhập theo đơn/)).toBeVisible()
    const hsd = page.getByLabel(/^Hạn sử dụng /)
    await expect(hsd).toHaveCount(4) // 4 dòng của nhóm NCC sữa, mỗi dòng một lô mới
    for (let i = 0; i < 4; i++) {
      await hsd.nth(i).click()
      await page.keyboard.type('31/01/2027')
      await page.keyboard.press('Enter')
    }
    await expect(page.getByText(/dòng chưa hợp lệ/)).toHaveCount(0)
    await shot(page, 'demo-03-nhap-hang-tu-don')
    await page.getByRole('button', { name: 'Hoàn thành — nhập kho' }).click()
    await page.getByRole('button', { name: 'Nhập kho', exact: true }).click()
    await expect(page.getByText(/Đã nhập kho — phiếu PN\d{6}/)).toBeVisible()
    expect(money(await stockText(page, 'SP000644'))).toBe(tonBetagenTruoc + 24)
  })

  await test.step('3b · 08:30 Rau củ về: nhập lô cam sành, bí ngòi (seed không còn lô hàng cân nào bán được)', async () => {
    const hsd = await page.evaluate(() => {
      const d = new Date(Date.now() + 6 * 86_400_000)
      return d.toLocaleDateString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })
    })
    await page.goto('/giao-dich/nhap-hang/tao-moi')
    await page.getByRole('combobox', { name: 'Nhà cung cấp' }).click()
    await page.keyboard.type('NCC015')
    await page.locator('.ant-select-item-option', { hasText: 'NCC015' }).click()
    for (const [code, name, qty] of [
      ['SP000232', 'Cam sành tươi RSMart Good kg', '10'],
      ['SP000460', 'Bí ngòi xanh tươi RSMart Good kg', '5'],
    ] as const) {
      await page.getByLabel('Chọn hàng hóa').fill(code)
      await page.locator('.ant-select-item-option', { hasText: code }).click()
      await page.getByLabel(`Số lượng ${name}`).fill(qty)
      await page.getByLabel(`Hạn sử dụng ${name}`).click()
      await page.keyboard.type(hsd)
      await page.keyboard.press('Enter')
    }
    await expect(page.getByText(/dòng chưa hợp lệ/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Hoàn thành — nhập kho' }).click()
    await page.getByRole('button', { name: 'Nhập kho', exact: true }).click()
    await expect(page.getByText(/Đã nhập kho — phiếu PN\d{6}/)).toBeVisible()
  })

  await test.step('4 · Xuất hủy các lô đã hết hạn → báo cáo HSD không còn lô hết hạn', async () => {
    await page.goto('/hang-hoa/xuat-huy/tao-moi')
    const addAll = page.getByRole('button', { name: /Thêm tất cả lô hết hạn \(\d+\)/ })
    await addAll.click()
    await expect(page.getByText(/Đã thêm \d+ lô hết hạn/)).toBeVisible()
    await page.getByRole('button', { name: /Hoàn thành — trừ kho/ }).click()
    await page.getByRole('button', { name: 'Xuất hủy', exact: true }).click()
    await expect(page.getByText(/Đã trừ kho \d+ lô/)).toBeVisible({ timeout: 20_000 })
    await page.goto('/bao-cao/hang-hoa?tab=han-su-dung')
    await expect(page.locator('tr[data-row-key="HET_HAN"]')).toContainText(/chờ xuất hủy\s*0\s*0/)
    await shot(page, 'demo-04-bao-cao-hsd-sau-huy')
  })

  const sales: Array<{ ma: string; tong: number }> = []
  await test.step('5 · 09:00 Thu ngân mở ca, bán 10 hóa đơn (mã vạch, hàng KG, KM bánh kẹo, VietQR, 2 phương thức)', async () => {
    await switchRole(page, THU_NGAN)
    await page.goto('/ban-hang')
    await page.getByLabel('Tiền đầu ca').fill('500000')
    await page.getByRole('button', { name: 'Mở ca' }).click()
    const banh = 'Bánh La Gustosa nhân kem hương dừa'
    // 1. Quét mã vạch bánh → KM bánh kẹo tự áp
    const search = page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' })
    await search.fill('2000000000015')
    await search.press('Enter')
    await expect(page.getByText(/Giảm 10% bánh kẹo −2\.200/)).toBeVisible()
    await shot(page, 'demo-05-pos-km-banh-keo')
    await search.fill('')
    sales.push(await sell(page, [], 'TIEN_MAT'))
    // 2. Bánh cookie × 2 (gõ mã + Enter hai lần)
    sales.push(
      await sell(page, [{ code: 'SP000002', name: 'Bánh cookie giòn RSMart Cook', qty: '2' }], 'TIEN_MAT'),
    )
    // 3. Cam sành 0,75 kg
    await page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' }).fill('SP000232')
    await page.getByRole('combobox', { name: 'Tìm hàng hoặc quét mã vạch' }).press('Enter')
    await page.getByLabel('Số lượng Cam sành tươi RSMart Good kg').fill('0,75')
    await page.getByLabel('Số lượng Cam sành tươi RSMart Good kg').press('Tab')
    await expect(page.getByLabel('Khách cần trả')).toHaveText('24.000 ₫')
    sales.push(await sell(page, [], 'TIEN_MAT'))
    // 4. Coca × 2 trả bằng chuyển khoản (QR minh họa)
    sales.push(
      await sell(
        page,
        [{ code: 'SP000580', name: 'Nước ngọt có gas Coca-Cola lon 330ml', qty: '2' }],
        'CHUYEN_KHOAN',
      ),
    )
    // 5. Hai món, trả tiền mặt + thẻ
    sales.push(
      await sell(
        page,
        [
          { code: 'SP000018', name: 'Bánh quy socola ngũ cốc' },
          { code: 'SP000580', name: 'Nước ngọt có gas Coca-Cola lon 330ml' },
        ],
        'KET_HOP_THE',
      ),
    )
    // 6–10. Hóa đơn tiền mặt
    sales.push(await sell(page, [{ code: 'SP000019', name: 'Bánh xốp phô mai' }], 'TIEN_MAT'))
    sales.push(await sell(page, [{ code: 'SP000017', name: 'Bánh cookie hương vani', qty: '3' }], 'TIEN_MAT'))
    sales.push(
      await sell(
        page,
        [{ code: 'SP000460', name: 'Bí ngòi xanh tươi RSMart Good kg', qty: '1,2' }],
        'TIEN_MAT',
      ),
    )
    sales.push(await sell(page, [{ code: 'SP000004', name: 'Bánh Palmier RSMart Cook' }], 'TIEN_MAT'))
    sales.push(await sell(page, [{ code: 'SP000001', name: banh }], 'TIEN_MAT'))
    expect(sales.map((s) => s.ma)).toEqual(
      Array.from({ length: 10 }, (_, i) => `HD${String(i + 1).padStart(6, '0')}`),
    )
  })

  await test.step('6 · Khách trả 1 gói cookie: hoàn theo giá đã giảm KM, nhập lại đúng lô', async () => {
    await page.goto('/giao-dich/hoa-don')
    await page.locator('tr[data-row-key="HD000002"]').getByText('HD000002').click()
    await page.getByRole('button', { name: /Trả hàng/ }).click()
    await page.getByLabel('Số lượng trả dòng 1').fill('1')
    // 35.000 − 10% KM = 31.500
    await expect(page.locator('.rs-doc-summary')).toContainText('31.500 ₫')
    await shot(page, 'demo-06-tra-hang-gia-da-giam')
    await page.getByRole('button', { name: /Hoàn tiền 31\.500/ }).click()
    await page.getByRole('button', { name: 'Hoàn tiền', exact: true }).click()
    await expect(page).toHaveURL(/tra-hang\/TH000001$/)
  })

  await test.step('7 · Quản lý duyệt giảm 20% lô sữa chua cận hạn → KM nháp theo lô', async () => {
    await switchRole(page, CHU)
    await page.goto('/ai/de-xuat-giam-gia')
    const pct = page.getByLabel('Mức giảm lô LH202610_0609')
    await pct.fill('20')
    await pct.press('Tab')
    await shot(page, 'demo-07-ai-giam-gia-20')
    await page.getByRole('button', { name: /Duyệt/ }).first().click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Duyệt & tạo KM nháp/ })
      .click()
    await expect(page.getByRole('link', { name: 'KM_CH001_036' }).first()).toBeVisible()
    await expect(page.getByText('Đã duyệt (sửa)')).toBeVisible()
  })

  await test.step('8 · Kiểm kho nhóm Đồ uống: lệch 2, cân bằng kho', async () => {
    await page.goto('/hang-hoa/kiem-kho/tao-moi')
    await page.getByRole('button', { name: 'Thêm theo nhóm hàng' }).click()
    await page.getByLabel('Nhóm hàng cần kiểm').click()
    await page.keyboard.type('Đồ uống')
    await page
      .locator('.ant-select-tree-node-content-wrapper', { hasText: /^Đồ uống \(\d+\)$/ })
      .first()
      .click()
    await page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).click()
    await expect(page.getByText(/Đã thêm \d+ lô/)).toBeVisible()
    await page.getByRole('button', { name: /Điền tồn hệ thống cho dòng chưa đếm/ }).click()
    const first = page.getByLabel(/^Số đếm thực tế lô /).first()
    const he = Number(((await first.inputValue()) || '0').replace(/\./g, '').replace(',', '.'))
    expect(he).toBeGreaterThanOrEqual(2)
    await first.fill(String(he - 2))
    await first.press('Tab')
    await shot(page, 'demo-08-kiem-kho-do-uong')
    await page.getByRole('button', { name: /Hoàn thành — cân bằng kho/ }).click()
    await page.getByRole('button', { name: 'Cân bằng kho', exact: true }).click()
    await expect(page.getByText(/Đã cân bằng kho: 1 dòng lệch/)).toBeVisible({ timeout: 20_000 })
  })

  let tienMatDuKien = 0
  await test.step('9 · 21:00 Thu ngân kết ca: đếm tiền, chênh lệch 0 ₫', async () => {
    await switchRole(page, THU_NGAN)
    await page.goto('/ban-hang/ket-ca')
    const row = page.locator('.ant-descriptions-row', { hasText: '= Tiền mặt dự kiến' })
    tienMatDuKien = money(await row.locator('.ant-descriptions-item-content').first().textContent())
    expect(tienMatDuKien).toBeGreaterThan(500_000)
    await page.getByLabel('Tiền mặt đếm thực tế').fill(String(tienMatDuKien))
    await expect(page.getByText('Khớp tiền mặt')).toBeVisible()
    await shot(page, 'demo-09-ket-ca')
    await page.getByRole('button', { name: 'Kết ca', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Kết ca', exact: true }).click()
    await expect(page.locator('.ant-result-title')).toHaveText('Đã kết ca CA000001')
  })

  await test.step('10 · Báo cáo cuối ngày, Xuất nhập tồn khớp Tổng quan & Sổ quỹ', async () => {
    await switchRole(page, CHU)
    const tongDoanhThu = sales.reduce((s, x) => s + x.tong, 0)
    await page.goto('/tong-quan')
    await expect(page.getByTestId('kpi-soDon')).toHaveText('10')
    await expect(page.getByTestId('kpi-doanhThu')).toHaveText(vnd(tongDoanhThu))
    await expect(page.getByTestId('kpi-traHang')).toHaveText(vnd(31_500))
    const laiGop = await page.getByTestId('kpi-laiGop').textContent()
    await shot(page, 'demo-10a-tong-quan-cuoi-ngay', true)

    await page.goto(`/bao-cao/cuoi-ngay?ngay=${ngay}`)
    const sum = page.getByRole('status', { name: 'Tổng hợp' })
    await expect(sum).toContainText('Số đơn: 10')
    await expect(sum).toContainText(`Doanh thu: ${vnd(tongDoanhThu)}`)
    await expect(sum).toContainText(`Doanh thu thuần: ${vnd(tongDoanhThu - 31_500)}`)
    await expect(sum).toContainText(`Lãi gộp: ${laiGop}`)
    await shot(page, 'demo-10b-bao-cao-cuoi-ngay', true)

    await page.goto(`/so-quy?ky=custom&tuNgay=${ngay}&denNgay=${ngay}`)
    const quy = page.getByRole('status', { name: 'Tổng hợp' })
    await expect(quy).toContainText(`Tổng thu: ${vnd(tongDoanhThu)}`)
    await shot(page, 'demo-10c-so-quy')

    // Xuất nhập tồn: tồn cuối kỳ của Coca = tồn kho trên trang hàng hóa
    await page.goto('/bao-cao/hang-hoa?tab=xuat-nhap-ton&q=SP000580')
    const xnt = page.locator('tr[data-row-key="SP000580"]')
    await expect(xnt).toBeVisible()
    const cells = await xnt.locator('td').allTextContents()
    const tonCuoi = cells[8]?.trim() ?? ''
    await shot(page, 'demo-10d-xuat-nhap-ton')
    expect(await stockText(page, 'SP000580')).toBe(`${tonCuoi} lon`)
  })

  await test.step('11 · AI → Hiệu quả khuyến mại: scorecard KM bánh kẹo', async () => {
    await page.goto('/ai/hieu-qua-khuyen-mai?nhom=A')
    const row = page.locator('tr[data-row-key="KM_CH001_013"]')
    await expect(row).toContainText('Trung thu 2025 - bánh kẹo')
    await row.locator('.ant-table-row-expand-icon').click()
    await shot(page, 'demo-11-ai-hieu-qua-km')
  })

  expect(errors, errors.join('\n')).toEqual([])
})
