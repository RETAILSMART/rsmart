import { Space, Tooltip } from 'antd'
import type { SanPhamListItem } from '../api/types.ts'
import type { LocalDate } from '../domain/date.ts'
import { type ExpiryRules, expiryRulesForSku, expiryStatus } from '../domain/expiry.ts'
import { BrandTag } from './BrandTag.tsx'
import { ExpiryTag } from './ExpiryTag.tsx'
import { DateText } from './format.tsx'

type Item = Pick<SanPhamListItem, 'theoDoiHanSuDung' | 'hsdGanNhat' | 'soLoHetHanConTon' | 'soNgayCanhBaoHSD'>

/**
 * Ô "HSD gần nhất" của một hàng hóa — phân biệt đủ 4 trường hợp:
 * không theo dõi HSD · chưa có lô còn hàng · chỉ còn lô hết hạn (chờ xuất hủy) · lô sẽ bán tiếp theo (+ số lô hết hạn nếu có).
 */
export function HsdCell({ item, today, rules }: { item: Item; today: LocalDate; rules: ExpiryRules }) {
  if (!item.theoDoiHanSuDung) return <ExpiryTag status="KHONG_THEO_DOI" hsd={null} today={today} />
  const expiredNote =
    item.soLoHetHanConTon > 0 ? (
      <Tooltip title={`${item.soLoHetHanConTon} lô đã hết hạn còn tồn — cần lập phiếu xuất hủy`}>
        <span>
          <BrandTag tone="red">
            {item.hsdGanNhat ? `+${item.soLoHetHanConTon} lô hết hạn` : 'Hết hạn'}
          </BrandTag>
        </span>
      </Tooltip>
    ) : null
  if (!item.hsdGanNhat) {
    return (
      expiredNote ?? (
        <Tooltip title="Có theo dõi HSD nhưng hiện không có lô nào còn hàng bán được">
          <span>
            <BrandTag tone="neutral">Chưa có lô</BrandTag>
          </span>
        </Tooltip>
      )
    )
  }
  return (
    <Space size={6} wrap>
      <ExpiryTag
        status={expiryStatus(item.hsdGanNhat, today, expiryRulesForSku(rules, item.soNgayCanhBaoHSD))}
        hsd={item.hsdGanNhat}
        today={today}
      />
      <DateText date={item.hsdGanNhat} />
      {expiredNote}
    </Space>
  )
}
