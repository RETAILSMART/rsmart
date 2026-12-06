/** Ý định trò chuyện của Trợ lý RSMart: chào hỏi, giới thiệu, quyền của người hỏi, câu ngoài phạm vi. */
import { QUYEN_NHOM } from '../../app/labels.ts'
import type { YDinh } from '../types.ts'

export const GIOI_THIEU =
  'Mình là **Trợ lý RSMart** — hỏi mình về hàng hóa (giá, tồn kho, hạn sử dụng, khuyến mại), doanh thu, đề xuất của AI hoặc cách dùng phần mềm; viết sao cũng được, có dấu hay không dấu đều hiểu.'

export const Y_DINH_TRO_CHUYEN: YDinh[] = [
  {
    id: 'tc-chao',
    nhom: 'tro-chuyen',
    tieuDe: 'Chào trợ lý',
    cauMau: ['chào', 'xin chào', 'chào bạn', 'alo', 'chào em', 'hello trợ lý'],
    khaiNiemChinh: ['CHAO'],
    traLoi: (ctx) => ({
      khoi: [{ loai: 'van-ban', noiDung: `Chào ${ctx.taiKhoan.hoTen}! ${GIOI_THIEU}` }],
    }),
  },
  {
    id: 'tc-cam-on',
    nhom: 'tro-chuyen',
    tieuDe: 'Cảm ơn',
    cauMau: ['cảm ơn', 'cám ơn nhé', 'ok cảm ơn', 'được rồi', 'hay quá', 'tuyệt vời', 'hiểu rồi'],
    khaiNiemChinh: ['CAM_ON'],
    traLoi: () => ({ khoi: [{ loai: 'van-ban', noiDung: 'Không có gì! Cần gì cứ hỏi mình nhé.' }] }),
  },
  {
    id: 'tc-tam-biet',
    nhom: 'tro-chuyen',
    tieuDe: 'Tạm biệt',
    cauMau: ['tạm biệt', 'bye', 'hẹn gặp lại'],
    khaiNiemChinh: ['TAM_BIET'],
    traLoi: () => ({
      khoi: [{ loai: 'van-ban', noiDung: 'Tạm biệt! Bấm nút trợ lý (hoặc F1) khi cần nhé.' }],
    }),
  },
  {
    id: 'tc-ban-la-ai',
    nhom: 'tro-chuyen',
    tieuDe: 'Bạn là ai?',
    cauMau: ['bạn là ai', 'bạn tên gì', 'trợ lý là gì', 'em là ai', 'bạn là robot à'],
    khaiNiemChinh: ['BAN_LA_AI'],
    traLoi: (ctx) => ({
      khoi: [
        { loai: 'van-ban', noiDung: GIOI_THIEU },
        {
          loai: 'buoc',
          buoc: [
            `Mình **chỉ đọc** dữ liệu theo đúng quyền của bạn (${ctx.taiKhoan.tenVaiTro}) — không bán hàng, không sửa giá, không duyệt hay tạo phiếu giùm.`,
            'Mình hiểu câu hỏi ngay trên trình duyệt và chỉ lấy số liệu từ máy chủ của cửa hàng — không gửi đi đâu khác.',
            'Lịch sử trò chuyện chỉ lưu trên trình duyệt này và tự xóa khi đăng xuất.',
          ],
        },
      ],
      goiY: ['Bạn giúp được gì?'],
    }),
  },
  {
    id: 'tc-giup',
    nhom: 'tro-chuyen',
    tieuDe: 'Bạn giúp được gì?',
    cauMau: ['bạn giúp được gì', 'hỏi được gì', 'help', 'trợ giúp', 'bạn làm được gì', 'tôi nên hỏi gì'],
    khaiNiemChinh: ['GIUP'],
    traLoi: (ctx) => {
      const buoc: string[] = []
      if (ctx.can('HANG_HOA_XEM'))
        buoc.push(
          '**Hàng hóa**: "giá coca lon", "sữa tươi còn bao nhiêu", "hạn sử dụng bánh mì", "hàng nào sắp hết hạn", "hàng nào đang hết".',
        )
      if (ctx.can('BAN_HANG'))
        buoc.push('**Khuyến mại**: "đang có khuyến mãi gì", "bia tiger có giảm giá không".')
      if (ctx.can('GIA_VON_XEM')) buoc.push('**Giá vốn**: "giá vốn mì hảo hảo", "biên lãi sữa tươi".')
      if (ctx.can('BAO_CAO_XEM'))
        buoc.push(
          '**Số liệu**: "doanh thu hôm nay", "tuần này bán chạy gì", "hàng nào bán chậm", "khách hỏi gì mà hết".',
        )
      if (ctx.can('BAO_CAO_LOI_NHUAN')) buoc.push('**Lợi nhuận**: "lãi tháng này", "lợi nhuận hôm qua".')
      if (ctx.can('SO_QUY_XEM') || ctx.can('NHA_CUNG_CAP_QUAN_LY'))
        buoc.push('**Tiền**: "quỹ tiền mặt còn bao nhiêu", "đang nợ nhà cung cấp bao nhiêu".')
      if (ctx.can('KET_CA')) buoc.push('**Ca của bạn**: "ca này bán được bao nhiêu", "tiền trong két".')
      if (ctx.can('AI_XEM'))
        buoc.push(
          '**AI**: "nên nhập hàng gì", "nên giảm giá lô nào", "món nào có nguy cơ hết hàng", "dự báo sữa tươi tuần tới".',
        )
      buoc.push(
        '**Cách dùng phần mềm**: "làm sao nhập hàng", "kết ca thế nào", "phím tắt", "khách trả hàng", "mất mạng có bán được không".',
      )
      buoc.push('**Quyền của bạn**: "tôi có quyền gì".')
      return {
        khoi: [
          { loai: 'van-ban', noiDung: 'Bạn có thể hỏi mình, ví dụ:' },
          { loai: 'buoc', buoc },
        ],
      }
    },
  },
  {
    id: 'tc-quyen',
    nhom: 'tro-chuyen',
    tieuDe: 'Tôi có quyền gì?',
    cauMau: [
      'tôi có quyền gì',
      'quyền của tôi',
      'tôi được xem những gì',
      'vai trò của tôi là gì',
      'tôi là ai',
      'tài khoản của tôi có quyền gì',
    ],
    khaiNiemChinh: ['PHAN_QUYEN', 'CUA_TOI'],
    traLoi: (ctx) => {
      const co = QUYEN_NHOM.flatMap((n) => n.quyen.filter((q) => ctx.can(q.ma)).map((q) => q.nhan))
      return {
        khoi: [
          {
            loai: 'van-ban',
            noiDung: `Bạn đăng nhập là **${ctx.taiKhoan.hoTen}**, vai trò **${ctx.taiKhoan.tenVaiTro}** — ${co.length} quyền:`,
          },
          { loai: 'buoc', buoc: co },
          {
            loai: 'luu-y',
            noiDung: 'Mình chỉ trả lời trong phạm vi các quyền này. Cần thêm quyền: nhờ chủ cửa hàng.',
          },
        ],
      }
    },
  },
  {
    id: 'tc-ngoai-pham-vi',
    nhom: 'tro-chuyen',
    tieuDe: 'Câu hỏi ngoài cửa hàng',
    cauMau: [
      'kể chuyện cười',
      'giá vàng hôm nay',
      'bóng đá tối nay',
      'làm thơ đi',
      'tin tức mới',
      'tỷ giá đô la',
      'hát một bài',
    ],
    khaiNiemChinh: ['NGOAI_LE'],
    traLoi: () => ({
      khoi: [
        {
          loai: 'van-ban',
          noiDung:
            'Mình chỉ trả lời về cửa hàng RSMart (hàng hóa, giá, tồn kho, cách dùng phần mềm). Bạn thử hỏi:',
        },
      ],
      goiY: ['Hàng nào sắp hết hạn?', 'Phím tắt khi bán hàng', 'Bạn giúp được gì?'],
    }),
  },
]
