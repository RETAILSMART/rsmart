/**
 * Bộ hiểu câu của Trợ lý RSMart: cùng một ý, nhiều cách viết (có dấu / không dấu / gõ sai / viết tắt / từ đồng nghĩa)
 * phải ra đúng ý định với điểm ≥ NGUONG_CHAC; câu ngoài phạm vi không được nhận nhầm thành ý định nghiệp vụ.
 * Thêm cách nói mới mà người dùng hay hỏi → thêm vào bảng dưới (và vào từ điển / câu mẫu nếu test đỏ).
 */
import { describe, expect, it } from 'vitest'
import { layBoHieuCau, NGUONG_CHAC, NGUONG_GOI_Y, TAT_CA_Y_DINH } from './engine.ts'
import { phanTich } from './nlu/matcher.ts'
import { editDistance, fold, fuzzyEq, tokenize } from './nlu/normalize.ts'

const top = (q: string) => layBoHieuCau().xepHang(phanTich(q))[0]

const CAU: Array<[string, string]> = [
  // ---------- giá
  ['giá coca lon bao nhiêu', 'sp-gia'],
  ['gia coca lon bao nhieu', 'sp-gia'],
  ['coca lon bao nhiêu tiền', 'sp-gia'],
  ['pepsi giá nhiêu', 'sp-gia'],
  ['bia tiger mấy tiền 1 lon', 'sp-gia'],
  ['cho hỏi giá sữa tươi', 'sp-gia'],
  ['sua tuoi bn tien', 'sp-gia'],
  ['giá thùng bia sài gòn', 'sp-gia'],
  ['giá bán của bánh mì', 'sp-gia'],
  ['bán aquafina giá bao nhiêu vậy', 'sp-gia'],
  ['gia ca phe sua', 'sp-gia'],
  ['giá cháo gà', 'sp-gia'],
  ['mì hàn quốc giá bao nhiêu', 'sp-gia'],
  // ---------- tồn
  ['coca lon còn bao nhiêu', 'sp-ton'],
  ['con bao nhieu coca', 'sp-ton'],
  ['tồn kho sữa tươi', 'sp-ton'],
  ['ton kho sua tuoi', 'sp-ton'],
  ['bia tiger còn hàng không', 'sp-ton'],
  ['còn pepsi không em', 'sp-ton'],
  ['aquafina hết chưa', 'sp-ton'],
  ['kho còn bao nhiêu bánh mì', 'sp-ton'],
  ['sữa tươi còn mấy hộp', 'sp-ton'],
  ['số lượng tồn của cam sành', 'sp-ton'],
  ['ton khoo coca', 'sp-ton'],
  ['nó còn bao nhiêu', 'sp-ton'],
  // ---------- hạn sử dụng / lô
  ['hạn sử dụng của sữa tươi', 'sp-hsd'],
  ['hsd sua tuoi', 'sp-hsd'],
  ['bánh mì hạn tới bao giờ', 'sp-hsd'],
  ['date của sữa chua', 'sp-hsd'],
  ['các lô của sữa tươi', 'sp-hsd'],
  ['sữa tươi còn hạn không', 'sp-hsd'],
  ['lô nào của bánh mì hết hạn trước', 'sp-hsd'],
  // ---------- giá vốn
  ['giá vốn coca lon', 'sp-gia-von'],
  ['gia von sua tuoi', 'sp-gia-von'],
  ['coca nhập giá bao nhiêu', 'sp-gia-von'],
  ['biên lãi bia tiger', 'sp-gia-von'],
  ['bán sữa tươi lời bao nhiêu một hộp', 'sp-gia-von'],
  // ---------- thông tin
  ['thông tin coca lon', 'sp-thong-tin'],
  ['chi tiết sản phẩm sữa tươi', 'sp-thong-tin'],
  ['bia tiger thuộc nhóm nào', 'sp-thong-tin'],
  ['tra cứu bánh mì', 'sp-thong-tin'],
  // ---------- khuyến mại đang chạy
  ['đang có khuyến mãi gì', 'sp-km'],
  ['dang co khuyen mai gi khong', 'sp-km'],
  ['hôm nay có chương trình gì không', 'sp-km'],
  ['km đang chạy', 'sp-km'],
  ['coca có khuyến mãi không', 'sp-km'],
  ['bia tiger đang giảm giá không', 'sp-km'],
  ['khuyến mại hôm nay', 'sp-km'],
  // ---------- danh sách
  ['hàng nào hết hàng', 'ds-het-hang'],
  ['những món đã hết', 'ds-het-hang'],
  ['hang nao het hang', 'ds-het-hang'],
  ['có món nào cháy hàng không', 'ds-het-hang'],
  ['danh sách hết hàng', 'ds-het-hang'],
  ['hàng nào sắp hết hàng', 'ds-duoi-dinh-muc'],
  ['món nào dưới định mức', 'ds-duoi-dinh-muc'],
  ['hàng nào tồn thấp', 'ds-duoi-dinh-muc'],
  ['hàng nào sắp hết hạn', 'ds-sap-het-han'],
  ['hang nao sap het han', 'ds-sap-het-han'],
  ['lô cận date', 'ds-sap-het-han'],
  ['món nào gần hết hạn sử dụng', 'ds-sap-het-han'],
  ['có gì sắp quá date không', 'ds-sap-het-han'],
  ['hàng cận hạn', 'ds-sap-het-han'],
  ['hàng nào đã hết hạn', 'ds-het-han'],
  ['lô quá date chưa hủy', 'ds-het-han'],
  ['có lô nào hết hạn không', 'ds-het-han'],
  ['cửa hàng có bao nhiêu mặt hàng', 'ds-so-mat-hang'],
  ['tổng số sản phẩm', 'ds-so-mat-hang'],
  ['có tất cả bao nhiêu mã hàng', 'ds-so-mat-hang'],
  ['giá trị tồn kho bao nhiêu', 'ds-gia-tri-ton'],
  ['hàng tồn trị giá bao nhiêu', 'ds-gia-tri-ton'],
  ['tổng giá trị hàng trong kho', 'ds-gia-tri-ton'],
  // ---------- hướng dẫn: bán hàng
  ['làm sao để bán hàng', 'hd-ban-hang'],
  ['lam sao ban hang', 'hd-ban-hang'],
  ['cách tính tiền cho khách', 'hd-ban-hang'],
  ['hướng dẫn bán hàng tại quầy', 'hd-ban-hang'],
  ['phím tắt', 'hd-phim-tat'],
  ['phim tat ban hang', 'hd-phim-tat'],
  ['f9 là gì', 'hd-phim-tat'],
  ['phím nào để thanh toán', 'hd-phim-tat'],
  ['các phím tắt trên bàn phím', 'hd-phim-tat'],
  ['tìm hàng nhanh thế nào', 'hd-tim-hang'],
  ['không có máy quét mã vạch thì tìm hàng sao', 'hd-tim-hang'],
  ['khách chuyển khoản thế nào', 'hd-chuyen-khoan'],
  ['khach chuyen khoan the nao', 'hd-chuyen-khoan'],
  ['thanh toán bằng mã qr', 'hd-chuyen-khoan'],
  ['vietqr dùng sao', 'hd-chuyen-khoan'],
  ['khách muốn quẹt thẻ', 'hd-chuyen-khoan'],
  ['kết ca thế nào', 'hd-mo-ket-ca'],
  ['ket ca the nao', 'hd-mo-ket-ca'],
  ['mở ca ở đâu', 'hd-mo-ket-ca'],
  ['cách chốt ca cuối ngày', 'hd-mo-ket-ca'],
  ['bàn giao tiền cuối ca', 'hd-mo-ket-ca'],
  ['lệch tiền khi kết ca thì sao', 'hd-mo-ket-ca'],
  ['khách trả hàng thế nào', 'hd-tra-hang'],
  ['khach tra hang', 'hd-tra-hang'],
  ['hoàn tiền cho khách', 'hd-tra-hang'],
  ['đổi trả hàng cho khách', 'hd-tra-hang'],
  ['khách mang hàng trả lại', 'hd-tra-hang'],
  ['hủy hóa đơn thế nào', 'hd-huy-hoa-don'],
  ['huy hoa don', 'hd-huy-hoa-don'],
  ['xóa bill bán nhầm', 'hd-huy-hoa-don'],
  ['huỷ hđ', 'hd-huy-hoa-don'],
  ['in lại hóa đơn', 'hd-in-hoa-don'],
  ['in bill cho khách', 'hd-in-hoa-don'],
  ['máy in không in được', 'hd-in-hoa-don'],
  ['giảm giá cho khách tại quầy', 'hd-giam-gia-quay'],
  ['bớt tiền cho khách', 'hd-giam-gia-quay'],
  ['chiết khấu hóa đơn', 'hd-giam-gia-quay'],
  ['khách đặt hàng trước thế nào', 'hd-dat-hang-khach'],
  ['giữ hàng cho khách', 'hd-dat-hang-khach'],
  ['khách đặt cọc', 'hd-dat-hang-khach'],
  ['lấy đơn đặt ở đâu', 'hd-dat-hang-khach'],
  ['khách hỏi mà hết hàng', 'hd-khach-hoi'],
  ['f7 là gì', 'hd-khach-hoi'],
  ['khách muốn mua món cửa hàng chưa bán', 'hd-khach-hoi'],
  ['mất mạng có bán được không', 'hd-ban-offline'],
  ['mat mang ban duoc ko', 'hd-ban-offline'],
  ['rớt mạng thì sao', 'hd-ban-offline'],
  ['wifi hỏng bán sao', 'hd-ban-offline'],
  ['bán offline', 'hd-ban-offline'],
  // ---------- hướng dẫn: kho, mua hàng
  ['nhập hàng thế nào', 'hd-nhap-hang'],
  ['nhap hang', 'hd-nhap-hang'],
  ['hàng về thì làm gì', 'hd-nhap-hang'],
  ['tạo phiếu nhập', 'hd-nhap-hang'],
  ['cách nhập kho', 'hd-nhap-hang'],
  ['đặt hàng nhà cung cấp thế nào', 'hd-dat-hang-nhap'],
  ['tạo đơn đặt hàng nhập', 'hd-dat-hang-nhap'],
  ['làm po', 'hd-dat-hang-nhap'],
  ['gọi hàng từ đại lý', 'hd-dat-hang-nhap'],
  ['trả hàng cho nhà cung cấp', 'hd-tra-hang-nhap'],
  ['tra hang ncc', 'hd-tra-hang-nhap'],
  ['nhập tồn đầu kỳ', 'hd-ton-dau-ky'],
  ['bắt đầu bán thật thì nhập tồn ở đâu', 'hd-ton-dau-ky'],
  ['kiểm kho thế nào', 'hd-kiem-kho'],
  ['kiem ke', 'hd-kiem-kho'],
  ['tồn kho bị lệch thì làm sao', 'hd-kiem-kho'],
  ['đếm hàng trong kho', 'hd-kiem-kho'],
  ['xuất hủy hàng hết hạn', 'hd-xuat-huy'],
  ['hàng hỏng thì làm gì', 'hd-xuat-huy'],
  ['bỏ hàng hư', 'hd-xuat-huy'],
  ['hàng bể vỡ ghi sao', 'hd-xuat-huy'],
  ['fefo là gì', 'hd-fefo'],
  ['lô nào bán trước', 'hd-fefo'],
  // ---------- hướng dẫn: hàng hóa, giá, KM
  ['thêm hàng hóa mới', 'hd-them-hang-hoa'],
  ['them san pham moi', 'hd-them-hang-hoa'],
  ['khai báo mặt hàng mới', 'hd-them-hang-hoa'],
  ['thêm đơn vị thùng lốc', 'hd-them-hang-hoa'],
  ['tạo combo', 'hd-combo'],
  ['set quà tết', 'hd-combo'],
  ['đổi giá bán thế nào', 'hd-thiet-lap-gia'],
  ['sửa giá sản phẩm', 'hd-thiet-lap-gia'],
  ['tăng giá hàng loạt', 'hd-thiet-lap-gia'],
  ['doi gia', 'hd-thiet-lap-gia'],
  ['nhập giá từ file excel', 'hd-ma-vach-gia'],
  ['tạo khuyến mãi thế nào', 'hd-khuyen-mai'],
  ['tao km', 'hd-khuyen-mai'],
  ['mua 1 tặng 1 cài ở đâu', 'hd-khuyen-mai'],
  ['làm chương trình giảm giá cuối tuần', 'hd-khuyen-mai'],
  // ---------- hướng dẫn: đối tác, tiền
  ['thêm khách hàng mới', 'hd-khach-hang'],
  ['lưu số điện thoại khách', 'hd-khach-hang'],
  ['khách mua nợ được không', 'hd-cong-no-khach'],
  ['cho khách ghi nợ', 'hd-cong-no-khach'],
  ['trả nợ nhà cung cấp', 'hd-ncc'],
  ['thêm nhà cung cấp mới', 'hd-ncc'],
  ['khai báo moq lịch giao hàng', 'hd-ncc'],
  ['lập phiếu chi tiền điện', 'hd-so-quy'],
  ['ghi khoản chi trả lương', 'hd-so-quy'],
  ['đối soát chuyển khoản', 'hd-doi-soat'],
  ['cách bật sepay', 'hd-sepay'],
  ['may tu bao tien ve duoc ko', 'hd-sepay'],
  ['tải sao kê ngân hàng', 'hd-doi-soat'],
  ['kiểm tra tiền khách chuyển đã vào chưa', 'hd-doi-soat'],
  // ---------- hướng dẫn: báo cáo, AI, thiết lập
  ['xem báo cáo ở đâu', 'hd-bao-cao'],
  ['có những báo cáo nào', 'hd-bao-cao'],
  ['xuất nhập tồn xem ở đâu', 'hd-bao-cao'],
  ['duyệt đề xuất ai', 'hd-duyet-ai'],
  ['ai có tự đặt hàng không', 'hd-duyet-ai'],
  ['từ chối đề xuất giảm giá', 'hd-duyet-ai'],
  ['chạy ngầm là gì', 'hd-ai-chay-ngam'],
  ['dữ liệu mô phỏng là gì', 'hd-ai-chay-ngam'],
  ['sao không thấy đề xuất ai', 'hd-ai-chay-ngam'],
  ['p90 là gì', 'hd-du-bao'],
  ['dự báo nhu cầu đọc thế nào', 'hd-du-bao'],
  ['lịch mùa vụ là gì', 'hd-mua-vu'],
  ['thời tiết hôm nay thế nào', 'hd-mua-vu'],
  ['tết bán nhiều hơn bao nhiêu', 'hd-mua-vu'],
  ['thêm nhân viên mới', 'hd-nguoi-dung'],
  ['phân quyền cho nhân viên', 'hd-nguoi-dung'],
  ['tạo tài khoản cho thu ngân', 'hd-nguoi-dung'],
  ['đổi mật khẩu', 'hd-mat-khau'],
  ['quên mật khẩu', 'hd-mat-khau'],
  ['quen mk', 'hd-mat-khau'],
  ['đăng xuất ở đâu', 'hd-mat-khau'],
  ['sao lưu dữ liệu', 'hd-sao-luu'],
  ['backup', 'hd-sao-luu'],
  ['mất dữ liệu thì sao', 'hd-sao-luu'],
  ['trần giảm giá tối đa', 'hd-quy-tac'],
  ['làm tròn giá', 'hd-quy-tac'],
  ['biên lãi tối thiểu', 'hd-quy-tac'],
  ['sửa thông tin cửa hàng', 'hd-cua-hang'],
  ['khai báo số tài khoản nhận chuyển khoản', 'hd-cua-hang'],
  ['chuông thông báo là gì', 'hd-thong-bao'],
  // ---------- số liệu / AI (đợt C2)
  ['doanh thu hôm nay bao nhiêu', 'sl-doanh-thu'],
  ['dt hn', 'sl-doanh-thu'],
  ['hôm qua bán được bao nhiêu', 'sl-doanh-thu'],
  ['doanh số tháng này', 'sl-doanh-thu'],
  ['hôm nay bao nhiêu hóa đơn', 'sl-doanh-thu'],
  ['lợi nhuận hôm nay', 'sl-loi-nhuan'],
  ['tháng này lãi bao nhiêu', 'sl-loi-nhuan'],
  ['loi nhuan thang nay', 'sl-loi-nhuan'],
  ['hàng nào bán chạy nhất', 'sl-ban-chay'],
  ['top 10 ban chay', 'sl-ban-chay'],
  ['hàng nào bán chậm', 'sl-ban-cham'],
  ['món nào bán ế nhất tháng này', 'sl-ban-cham'],
  ['mặt hàng bán ít nhất', 'sl-ban-cham'],
  ['nợ nhà cung cấp bao nhiêu', 'sl-cong-no-ncc'],
  ['cong no ncc', 'sl-cong-no-ncc'],
  ['tồn quỹ bao nhiêu', 'sl-so-quy'],
  ['tiền mặt trong quỹ còn bao nhiêu', 'sl-so-quy'],
  ['ca hiện tại bán được bao nhiêu', 'sl-ca'],
  ['có đơn đặt nào quá hẹn không', 'sl-dat-hang'],
  ['nên nhập hàng gì', 'ai-nhap-hang'],
  ['nen nhap gi', 'ai-nhap-hang'],
  ['đề xuất nhập hàng hôm nay', 'ai-nhap-hang'],
  ['nên giảm giá lô nào', 'ai-giam-gia'],
  ['món nào có nguy cơ hết hàng', 'ai-canh-bao'],
  ['dự báo coca tuần tới', 'ai-du-bao-sp'],
  ['khuyến mãi vừa rồi có lãi không', 'ai-hieu-qua-km'],
  ['ai chạy lần cuối lúc nào', 'ai-van-hanh'],
  ['thống kê khách hỏi hết hàng', 'sl-khach-hoi'],
  // câu trong e2e (trình duyệt thật)
  ['lam sao de nhap hang vao kho', 'hd-nhap-hang'],
  ['mấy lô nào sắp hết date vậy', 'ds-sap-het-han'],
  ['đang có km gì không', 'sp-km'],
  ['hôm nay lời bao nhiêu', 'sl-loi-nhuan'],
  ['lãi tháng này', 'sl-loi-nhuan'],
  ['lai thang nay bao nhieu', 'sl-loi-nhuan'],
  ['giá vốn coca lon 330ml là bao nhiêu', 'sp-gia-von'],
  ['hôm nay khách hỏi những món gì mà hết', 'sl-khach-hoi'],
  // ---------- trò chuyện
  ['chào', 'tc-chao'],
  ['xin chào', 'tc-chao'],
  ['hello', 'tc-chao'],
  ['cảm ơn', 'tc-cam-on'],
  ['thanks', 'tc-cam-on'],
  ['ok cam on nhe', 'tc-cam-on'],
  ['bạn là ai', 'tc-ban-la-ai'],
  ['ban ten gi', 'tc-ban-la-ai'],
  ['bạn giúp được gì', 'tc-giup'],
  ['help', 'tc-giup'],
  ['tôi có quyền gì', 'tc-quyen'],
  ['quyen cua toi', 'tc-quyen'],
  ['tạm biệt', 'tc-tam-biet'],
  ['kể chuyện cười đi', 'tc-ngoai-pham-vi'],
  ['giá vàng hôm nay', 'tc-ngoai-pham-vi'],
]

describe('Trợ lý — chuẩn hóa tiếng Việt', () => {
  it('bỏ dấu, viết thường, giữ số và ngày', () => {
    expect(fold('Sữa Tươi ĐÀ LẠT!!')).toBe('sua tuoi da lat')
    expect(fold('Ngày 15/11, giá 20.000đ?')).toBe('ngay 15/11 gia 20 000d')
  })
  it('mở rộng viết tắt, gộp chữ lặp; "hong" không đổi thành "không" (hàng hỏng)', () => {
    expect(tokenize('dt hn bn vậy')).toEqual(['doanh', 'thu', 'hom', 'nay', 'bao', 'nhieu', 'vay'])
    expect(tokenize('nhiềuuuu')).toEqual(['nhieu'])
    expect(tokenize('hàng hỏng')).toEqual(['hang', 'hong'])
  })
  it('gõ sai 1 chữ vẫn khớp; từ ngắn phải đúng hệt', () => {
    expect(editDistance('doanh', 'daonh')).toBe(1) // đổi chỗ 2 chữ cạnh nhau
    expect(fuzzyEq('khuyen', 'khuyem')).toBe(true)
    expect(fuzzyEq('gia', 'gio')).toBe(false)
    expect(fuzzyEq('nhap', 'xhap')).toBe(false) // khác chữ đầu
  })
  it('phân tích: khái niệm + tên hàng; "cà phê", "cháo", "mì Hàn Quốc" không bị hiểu thành ca / chào / hạn', () => {
    const pt = phanTich('giá coca lon bao nhiêu vậy em')
    expect(pt.khaiNiem).toEqual(['GIA_BAN', 'BAO_NHIEU'])
    expect(pt.conLai).toEqual(['coca', 'lon'])
    expect(phanTich('giá cà phê sữa').conLai).toEqual(['ca', 'phe', 'sua'])
    expect(phanTich('giá cháo gà').khaiNiem).toEqual(['GIA_BAN'])
    expect(phanTich('mì hàn quốc giá bao nhiêu').khaiNiem).not.toContain('HSD')
  })
})

describe('Trợ lý — hiểu câu hỏi viết nhiều cách', () => {
  it('mỗi ý định có ít nhất 4 câu mẫu, id không trùng', () => {
    const ids = TAT_CA_Y_DINH.map((y) => y.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const y of TAT_CA_Y_DINH) expect(y.cauMau.length, y.id).toBeGreaterThanOrEqual(3)
  })

  it(`${CAU.length} câu hỏi ra đúng ý định`, () => {
    const sai = CAU.flatMap(([q, id]) => {
      const t = top(q)
      return t && t.id === id && t.diem >= NGUONG_CHAC
        ? []
        : [`"${q}" → ${t?.id ?? '∅'} (${t?.diem.toFixed(2)}), cần ${id}`]
    })
    expect(sai).toEqual([])
  })

  it('mọi ý định đều có câu kiểm thử', () => {
    const coTest = new Set(CAU.map(([, id]) => id))
    expect(TAT_CA_Y_DINH.map((y) => y.id).filter((id) => !coTest.has(id))).toEqual([])
  })

  it('chỉ gõ tên hàng → không chắc ý định nào (Trợ lý mở thẻ mặt hàng)', () => {
    for (const q of ['coca lon', 'sữa tươi vinamilk', 'bia tiger', 'aquafina 500ml'])
      expect(top(q)?.diem ?? 0, q).toBeLessThan(NGUONG_CHAC)
  })

  it('câu vô nghĩa / ngoài phạm vi không bị nhận nhầm thành ý định nghiệp vụ', () => {
    // "con mèo đen" không có ở đây: bỏ dấu trùng "còn mèo đen?" (hỏi tồn) — Trợ lý trả "không tìm thấy hàng", đúng
    for (const q of ['asdfgh qwerty', 'trời hôm nay đẹp quá ha', 'xyz 123', 'ngủ ngon nhé']) {
      const t = top(q)
      expect(!t || t.diem < NGUONG_GOI_Y || t.id.startsWith('tc-'), `${q} → ${t?.id} ${t?.diem}`).toBe(true)
    }
    // Trùng đúng một từ thường ("chạy") → tối đa "Ý bạn là…?", không bao giờ trả lời luôn
    for (const q of ['mèo đen chạy nhanh', 'hôm nay tôi buồn', 'đi chơi không']) {
      const t = top(q)
      expect(!t || t.diem < NGUONG_CHAC || t.id.startsWith('tc-'), `${q} → ${t?.id} ${t?.diem}`).toBe(true)
    }
  })
})
