/**
 * Câu hỏi gợi ý của Trợ lý RSMart theo màn hình đang mở và quyền của người dùng.
 * Mỗi câu khai báo ý định nó phải được hiểu thành — test `troLy.goiY.test.ts` kiểm từng câu (kể cả khi `{sp}` được thay
 * bằng tên một mặt hàng thật), nên câu gợi ý không bao giờ dẫn tới "mình chưa hiểu".
 */
import type { Quyen } from '../api/types.ts'
import { duocHoi, yDinhTheoId } from './engine.ts'
import { CHO_TRONG } from './nlu/matcher.ts'

export interface GoiY {
  /** Câu hiển thị; `{sp}` = tên một mặt hàng đang bán (bỏ câu nếu chưa có mặt hàng mẫu). */
  cau: string
  yDinh: string
}

/** Theo tiền tố đường dẫn — tiền tố dài hơn xét trước. */
const THEO_MAN_HINH: Array<[string, GoiY[]]> = [
  [
    '/ban-hang/ket-ca',
    [
      { cau: 'Ca hiện tại bán được bao nhiêu?', yDinh: 'sl-ca' },
      { cau: 'Mở ca, kết ca thế nào?', yDinh: 'hd-mo-ket-ca' },
      { cau: 'Ghi khoản thu, chi khác thế nào?', yDinh: 'hd-so-quy' },
    ],
  ],
  [
    '/ban-hang',
    [
      { cau: 'Phím tắt khi bán hàng', yDinh: 'hd-phim-tat' },
      { cau: `Giá ${CHO_TRONG}?`, yDinh: 'sp-gia' },
      { cau: 'Đang có khuyến mại gì?', yDinh: 'sp-km' },
      { cau: 'Khách trả hàng thế nào?', yDinh: 'hd-tra-hang' },
      { cau: 'Ca hiện tại bán được bao nhiêu?', yDinh: 'sl-ca' },
      { cau: 'Có đơn đặt nào đến hẹn, quá hẹn không?', yDinh: 'sl-dat-hang' },
      { cau: 'Khách chuyển khoản thế nào?', yDinh: 'hd-chuyen-khoan' },
      { cau: 'Mất mạng có bán được không?', yDinh: 'hd-ban-offline' },
    ],
  ],
  [
    '/hang-hoa/kiem-kho',
    [
      { cau: 'Kiểm kho thế nào?', yDinh: 'hd-kiem-kho' },
      { cau: 'Máy chọn lô nào để bán?', yDinh: 'hd-fefo' },
    ],
  ],
  ['/hang-hoa/xuat-huy', [{ cau: 'Lô nào đã hết hạn chờ hủy?', yDinh: 'ds-het-han' }]],
  ['/hang-hoa/ton-dau-ky', [{ cau: 'Nhập tồn đầu kỳ thế nào?', yDinh: 'hd-ton-dau-ky' }]],
  ['/hang-hoa/thiet-lap-gia', [{ cau: 'Đổi giá bán thế nào?', yDinh: 'hd-thiet-lap-gia' }]],
  [
    '/hang-hoa',
    [
      { cau: 'Lô nào sắp hết hạn?', yDinh: 'ds-sap-het-han' },
      { cau: 'Hàng nào đang hết?', yDinh: 'ds-het-hang' },
      { cau: `${CHO_TRONG} còn bao nhiêu?`, yDinh: 'sp-ton' },
      { cau: 'Thêm hàng hóa mới thế nào?', yDinh: 'hd-them-hang-hoa' },
      { cau: 'Tạo combo thế nào?', yDinh: 'hd-combo' },
    ],
  ],
  [
    '/giao-dich/nhap-hang',
    [
      { cau: 'Nhập hàng thế nào?', yDinh: 'hd-nhap-hang' },
      { cau: 'Nên nhập hàng gì?', yDinh: 'ai-nhap-hang' },
      { cau: 'Hàng nào sắp hết (dưới định mức)?', yDinh: 'ds-duoi-dinh-muc' },
    ],
  ],
  [
    '/giao-dich/dat-hang-nhap',
    [
      { cau: 'Nên nhập hàng gì?', yDinh: 'ai-nhap-hang' },
      { cau: 'Đặt hàng nhà cung cấp thế nào?', yDinh: 'hd-dat-hang-nhap' },
    ],
  ],
  ['/giao-dich/tra-hang-nhap', [{ cau: 'Trả hàng cho nhà cung cấp thế nào?', yDinh: 'hd-tra-hang-nhap' }]],
  [
    '/giao-dich/dat-hang',
    [
      { cau: 'Có đơn đặt nào đến hẹn, quá hẹn không?', yDinh: 'sl-dat-hang' },
      { cau: 'Khách đặt hàng, giữ hàng thế nào?', yDinh: 'hd-dat-hang-khach' },
    ],
  ],
  ['/giao-dich/tra-hang', [{ cau: 'Khách trả hàng thế nào?', yDinh: 'hd-tra-hang' }]],
  [
    '/giao-dich',
    [
      { cau: 'Hủy hóa đơn thế nào?', yDinh: 'hd-huy-hoa-don' },
      { cau: 'In hóa đơn, in lại thế nào?', yDinh: 'hd-in-hoa-don' },
    ],
  ],
  [
    '/doi-tac/nha-cung-cap',
    [
      { cau: 'Đang nợ nhà cung cấp bao nhiêu?', yDinh: 'sl-cong-no-ncc' },
      { cau: 'Trả nợ nhà cung cấp thế nào?', yDinh: 'hd-ncc' },
    ],
  ],
  [
    '/doi-tac',
    [
      { cau: 'Thêm khách hàng thế nào?', yDinh: 'hd-khach-hang' },
      { cau: 'Khách mua nợ được không?', yDinh: 'hd-cong-no-khach' },
    ],
  ],
  [
    '/khuyen-mai',
    [
      { cau: 'Đang có khuyến mại gì?', yDinh: 'sp-km' },
      { cau: 'Khuyến mại vừa rồi có lãi không?', yDinh: 'ai-hieu-qua-km' },
      { cau: 'Tạo khuyến mại thế nào?', yDinh: 'hd-khuyen-mai' },
    ],
  ],
  ['/so-quy/doi-soat-chuyen-khoan', [{ cau: 'Đối soát chuyển khoản thế nào?', yDinh: 'hd-doi-soat' }]],
  [
    '/so-quy',
    [
      { cau: 'Quỹ tiền mặt còn bao nhiêu?', yDinh: 'sl-so-quy' },
      { cau: 'Ghi khoản thu, chi khác thế nào?', yDinh: 'hd-so-quy' },
    ],
  ],
  [
    '/bao-cao/khach-hoi-het-hang',
    [{ cau: 'Hôm nay khách hỏi những hàng gì mà hết?', yDinh: 'sl-khach-hoi' }],
  ],
  [
    '/bao-cao',
    [
      { cau: 'Doanh thu tháng này?', yDinh: 'sl-doanh-thu' },
      { cau: 'Lợi nhuận tháng này?', yDinh: 'sl-loi-nhuan' },
      { cau: 'Hàng nào bán chạy nhất?', yDinh: 'sl-ban-chay' },
      { cau: 'Hàng nào bán chậm?', yDinh: 'sl-ban-cham' },
      { cau: 'Xem báo cáo ở đâu?', yDinh: 'hd-bao-cao' },
    ],
  ],
  ['/ai/lich-mua-vu', [{ cau: 'Lịch mùa vụ, lễ tết của AI là gì?', yDinh: 'hd-mua-vu' }]],
  [
    '/ai/du-bao',
    [
      { cau: 'Dự báo bán 7 ngày tới?', yDinh: 'ai-du-bao-sp' },
      { cau: `Dự báo ${CHO_TRONG} tuần tới?`, yDinh: 'ai-du-bao-sp' },
      { cau: 'Dự báo nhu cầu của AI đọc thế nào?', yDinh: 'hd-du-bao' },
    ],
  ],
  [
    '/ai',
    [
      { cau: 'Nên nhập hàng gì?', yDinh: 'ai-nhap-hang' },
      { cau: 'Nên giảm giá lô nào?', yDinh: 'ai-giam-gia' },
      { cau: 'Món nào có nguy cơ hết hàng?', yDinh: 'ai-canh-bao' },
      { cau: 'AI chạy lần cuối lúc nào?', yDinh: 'ai-van-hanh' },
      { cau: 'Duyệt đề xuất AI thế nào?', yDinh: 'hd-duyet-ai' },
      { cau: 'AI chạy ngầm nghĩa là gì?', yDinh: 'hd-ai-chay-ngam' },
    ],
  ],
  ['/thiet-lap/nguoi-dung', [{ cau: 'Thêm nhân viên, phân quyền thế nào?', yDinh: 'hd-nguoi-dung' }]],
  ['/thiet-lap/sao-luu', [{ cau: 'Sao lưu dữ liệu thế nào?', yDinh: 'hd-sao-luu' }]],
  [
    '/thiet-lap/quy-tac-kinh-doanh',
    [{ cau: 'Đổi quy tắc giảm giá, biên lãi thế nào?', yDinh: 'hd-quy-tac' }],
  ],
  ['/thiet-lap', [{ cau: 'Sửa thông tin cửa hàng ở đâu?', yDinh: 'hd-cua-hang' }]],
]

/** Câu chung, thêm vào sau câu của màn hình. */
const CHUNG: GoiY[] = [
  { cau: 'Doanh thu hôm nay?', yDinh: 'sl-doanh-thu' },
  { cau: 'Nên nhập hàng gì?', yDinh: 'ai-nhap-hang' },
  { cau: 'Lô nào sắp hết hạn?', yDinh: 'ds-sap-het-han' },
  { cau: `Giá ${CHO_TRONG}?`, yDinh: 'sp-gia' },
  { cau: 'Đang có khuyến mại gì?', yDinh: 'sp-km' },
  { cau: 'Hàng nào đang hết?', yDinh: 'ds-het-hang' },
  { cau: 'Phím tắt khi bán hàng', yDinh: 'hd-phim-tat' },
  { cau: 'Nhập hàng thế nào?', yDinh: 'hd-nhap-hang' },
  { cau: 'Tôi có quyền gì?', yDinh: 'tc-quyen' },
  { cau: 'Bạn giúp được gì?', yDinh: 'tc-giup' },
]

export const TAT_CA_GOI_Y: readonly GoiY[] = [...THEO_MAN_HINH.flatMap(([, g]) => g), ...CHUNG]

/** Tối đa `toiDa` câu gợi ý cho màn hình `duongDan`, chỉ câu người dùng có quyền hỏi. */
export function goiYChoManHinh(
  duongDan: string,
  can: (q: Quyen) => boolean,
  tenHangMau: string | undefined,
  toiDa = 6,
): string[] {
  const manHinh = THEO_MAN_HINH.find(([p]) => duongDan === p || duongDan.startsWith(`${p}/`))?.[1] ?? []
  const out: string[] = []
  for (const g of [...manHinh, ...CHUNG]) {
    const yd = yDinhTheoId(g.yDinh)
    if (!yd || !duocHoi(yd, can)) continue
    if (g.cau.includes(CHO_TRONG) && !tenHangMau) continue
    const cau = g.cau.replace(CHO_TRONG, tenHangMau ?? '')
    if (!out.includes(cau)) out.push(cau)
    if (out.length >= toiDa) break
  }
  return out
}
