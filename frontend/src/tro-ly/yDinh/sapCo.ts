/**
 * Câu hỏi số liệu kinh doanh / đề xuất AI — đợt C2 sẽ trả lời trực tiếp. Đợt C1: Trợ lý vẫn HIỂU câu hỏi (để không nhầm
 * sang ý khác), kiểm quyền, rồi chỉ màn hình đang có số liệu đó. Đổi sang câu trả lời thật: thay `traLoi` ở C2.
 */
import type { Quyen } from '../../api/types.ts'
import type { KhaiNiem } from '../nlu/lexicon.ts'
import type { YDinh } from '../types.ts'

interface Mau {
  id: string
  tieuDe: string
  chuDe: string
  cauMau: string[]
  khaiNiemChinh: KhaiNiem[]
  quyen: Quyen[]
  coTenHang?: boolean
  manHinh: Array<{ nhan: string; duongDan: string }>
}

const MAU: Mau[] = [
  {
    id: 'sl-doanh-thu',
    tieuDe: 'Doanh thu hôm nay bao nhiêu?',
    chuDe: 'doanh thu',
    cauMau: [
      'doanh thu hôm nay bao nhiêu',
      'hôm qua bán được bao nhiêu',
      'doanh số tháng này',
      'tuần này thu được bao nhiêu tiền',
      'bán được bao nhiêu tiền rồi',
      'hôm nay bao nhiêu hóa đơn',
      'số đơn hôm nay',
      'so sánh doanh thu với tuần trước',
    ],
    khaiNiemChinh: ['DOANH_THU', 'HOA_DON', 'BAN_HANG'],
    quyen: ['BAO_CAO_XEM'],
    manHinh: [
      { nhan: 'Tổng quan', duongDan: '/tong-quan' },
      { nhan: 'Báo cáo cuối ngày', duongDan: '/bao-cao/cuoi-ngay' },
      { nhan: 'Báo cáo bán hàng', duongDan: '/bao-cao/ban-hang' },
    ],
  },
  {
    id: 'sl-loi-nhuan',
    tieuDe: 'Lợi nhuận hôm nay bao nhiêu?',
    chuDe: 'lợi nhuận',
    cauMau: [
      'lợi nhuận hôm nay',
      'tháng này lãi bao nhiêu',
      'lãi gộp tuần này',
      'cửa hàng có lời không',
      'tiền lời hôm qua',
    ],
    khaiNiemChinh: ['LOI_NHUAN'],
    quyen: ['BAO_CAO_XEM', 'BAO_CAO_LOI_NHUAN'],
    manHinh: [
      { nhan: 'Tổng quan', duongDan: '/tong-quan' },
      { nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' },
    ],
  },
  {
    id: 'sl-ban-chay',
    tieuDe: 'Hàng nào bán chạy nhất?',
    chuDe: 'hàng bán chạy / bán chậm',
    cauMau: [
      'hàng nào bán chạy nhất',
      'top 10 bán chạy',
      'món bán nhiều nhất tuần này',
      'hàng nào bán chậm',
      'hàng ế',
      'món nào không bán được',
    ],
    khaiNiemChinh: ['BAN_CHAY', 'BAN_CHAM'],
    quyen: ['BAO_CAO_XEM'],
    manHinh: [
      { nhan: 'Tổng quan (top 10 bảy ngày)', duongDan: '/tong-quan' },
      { nhan: 'Báo cáo hàng hóa', duongDan: '/bao-cao/hang-hoa' },
    ],
  },
  {
    id: 'sl-cong-no-ncc',
    tieuDe: 'Đang nợ nhà cung cấp bao nhiêu?',
    chuDe: 'công nợ nhà cung cấp',
    cauMau: [
      'nợ nhà cung cấp bao nhiêu',
      'công nợ nhà cung cấp',
      'còn nợ đại lý nào',
      'tổng công nợ phải trả',
      'đang nợ ncc bao nhiêu tiền',
    ],
    khaiNiemChinh: ['CONG_NO', 'NCC'],
    quyen: ['NHA_CUNG_CAP_QUAN_LY'],
    manHinh: [{ nhan: 'Nhà cung cấp', duongDan: '/doi-tac/nha-cung-cap' }],
  },
  {
    id: 'sl-so-quy',
    tieuDe: 'Quỹ tiền mặt còn bao nhiêu?',
    chuDe: 'sổ quỹ',
    cauMau: [
      'tồn quỹ bao nhiêu',
      'tiền mặt trong quỹ còn bao nhiêu',
      'hôm nay chi bao nhiêu tiền',
      'tổng thu chi tháng này',
      'quỹ ngân hàng còn bao nhiêu',
    ],
    khaiNiemChinh: ['SO_QUY'],
    quyen: ['SO_QUY_XEM'],
    manHinh: [{ nhan: 'Sổ quỹ', duongDan: '/so-quy' }],
  },
  {
    id: 'sl-ca',
    tieuDe: 'Ca hiện tại bán được bao nhiêu?',
    chuDe: 'ca đang mở',
    cauMau: [
      'ca hiện tại bán được bao nhiêu',
      'tiền trong két bao nhiêu',
      'ca này thu bao nhiêu tiền mặt',
      'ca của tôi bao nhiêu hóa đơn',
    ],
    khaiNiemChinh: ['CA', 'KET_CA'],
    quyen: ['KET_CA'],
    manHinh: [{ nhan: 'Kết ca', duongDan: '/ban-hang/ket-ca' }],
  },
  {
    id: 'sl-dat-hang',
    tieuDe: 'Có đơn đặt nào đến hẹn, quá hẹn không?',
    chuDe: 'đơn đặt của khách',
    cauMau: [
      'có đơn đặt nào quá hẹn không',
      'đơn đặt hôm nay',
      'khách nào hẹn lấy hàng hôm nay',
      'đơn đặt đang giữ hàng',
    ],
    khaiNiemChinh: ['QUA_HEN', 'DAT_HANG_KHACH'],
    quyen: ['BAN_HANG'],
    manHinh: [{ nhan: 'Đặt hàng (khách)', duongDan: '/giao-dich/dat-hang' }],
  },
  {
    id: 'sl-khach-hoi',
    tieuDe: 'Hôm nay khách hỏi những hàng gì mà hết?',
    chuDe: 'khách hỏi mà hết hàng',
    cauMau: [
      'hôm nay khách hỏi hàng gì hết',
      'món nào khách hỏi nhiều mà không có',
      'thống kê khách hỏi hết hàng',
      'tuần này khách hỏi những món nào',
      'báo cáo khách hỏi mà hết hàng',
    ],
    khaiNiemChinh: ['KHACH_HOI'],
    quyen: ['BAO_CAO_XEM'],
    manHinh: [{ nhan: 'Báo cáo khách hỏi hết hàng', duongDan: '/bao-cao/khach-hoi-het-hang' }],
  },
  {
    id: 'ai-nhap-hang',
    tieuDe: 'Nên nhập hàng gì?',
    chuDe: 'đề xuất nhập hàng',
    cauMau: [
      'nên nhập hàng gì',
      'đề xuất nhập hàng hôm nay',
      'cần đặt thêm hàng gì',
      'ai gợi ý nhập bao nhiêu',
      'tuần này nên nhập gì',
    ],
    khaiNiemChinh: ['DE_XUAT', 'NHAP_HANG', 'DAT_HANG_NHAP'],
    quyen: ['AI_XEM'],
    manHinh: [{ nhan: 'Đề xuất nhập hàng', duongDan: '/ai/de-xuat-nhap-hang' }],
  },
  {
    id: 'ai-giam-gia',
    tieuDe: 'Nên giảm giá lô nào?',
    chuDe: 'đề xuất giảm giá',
    cauMau: [
      'nên giảm giá lô nào',
      'đề xuất giảm giá',
      'lô nào nên xả hàng',
      'ai gợi ý giảm giá gì',
      'giảm bao nhiêu phần trăm thì bán hết',
    ],
    khaiNiemChinh: ['DE_XUAT', 'GIAM_GIA'],
    quyen: ['AI_XEM'],
    manHinh: [{ nhan: 'Đề xuất giảm giá', duongDan: '/ai/de-xuat-giam-gia' }],
  },
  {
    id: 'ai-canh-bao',
    tieuDe: 'Món nào có nguy cơ hết hàng?',
    chuDe: 'cảnh báo tồn kho của AI',
    cauMau: [
      'cảnh báo tồn kho',
      'món nào có nguy cơ hết hàng',
      'ai cảnh báo gì',
      'hàng nào sắp cháy hàng theo dự báo',
      'rủi ro hết hàng',
    ],
    khaiNiemChinh: ['NGUY_CO', 'THONG_BAO', 'AI', 'DU_BAO'],
    quyen: ['AI_XEM'],
    manHinh: [{ nhan: 'Cảnh báo tồn kho', duongDan: '/ai/canh-bao-ton-kho' }],
  },
  {
    id: 'ai-du-bao-sp',
    tieuDe: 'Dự báo một mặt hàng tuần tới bán bao nhiêu?',
    chuDe: 'dự báo bán của từng mặt hàng',
    cauMau: [
      'dự báo {sp} tuần tới',
      'tuần sau bán được bao nhiêu {sp}',
      '{sp} dự báo bán bao nhiêu',
      'ngày mai bán bao nhiêu {sp}',
    ],
    khaiNiemChinh: ['DU_BAO'],
    quyen: ['AI_XEM'],
    coTenHang: true,
    manHinh: [{ nhan: 'Dự báo nhu cầu', duongDan: '/ai/du-bao' }],
  },
  {
    id: 'ai-hieu-qua-km',
    tieuDe: 'Khuyến mại vừa rồi có lãi không?',
    chuDe: 'hiệu quả khuyến mại',
    cauMau: [
      'khuyến mãi vừa rồi có lãi không',
      'hiệu quả khuyến mại',
      'chương trình giảm giá có hiệu quả không',
      'km nào lời nhất',
    ],
    khaiNiemChinh: ['KHUYEN_MAI', 'LOI_NHUAN'],
    quyen: ['AI_XEM'],
    manHinh: [{ nhan: 'Hiệu quả khuyến mại', duongDan: '/ai/hieu-qua-khuyen-mai' }],
  },
  {
    id: 'ai-van-hanh',
    tieuDe: 'AI chạy lần cuối lúc nào?',
    chuDe: 'tình trạng chạy AI',
    cauMau: ['ai chạy lần cuối lúc nào', 'ai có lỗi không', 'kết quả ai mới chưa', 'ai cập nhật chưa'],
    khaiNiemChinh: ['AI'],
    quyen: ['AI_XEM'],
    manHinh: [{ nhan: 'Vận hành AI', duongDan: '/ai/van-hanh' }],
  },
]

export const Y_DINH_SAP_CO: YDinh[] = MAU.map((m) => ({
  id: m.id,
  nhom: m.id.startsWith('ai-') ? 'ai' : 'so-lieu',
  tieuDe: m.tieuDe,
  cauMau: m.cauMau,
  khaiNiemChinh: m.khaiNiemChinh,
  quyen: m.quyen,
  coTenHang: m.coTenHang,
  traLoi: () => ({
    khoi: [
      {
        loai: 'van-ban',
        noiDung: `Mình hiểu bạn hỏi về **${m.chuDe}**, nhưng bản này chưa trả lời trực tiếp được (sẽ có ở bản cập nhật tới). Số liệu đang có ở:`,
      },
      { loai: 'lien-ket', muc: m.manHinh },
    ],
  }),
}))
