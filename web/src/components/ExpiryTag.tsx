import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  MinusCircleOutlined,
} from '@ant-design/icons'
import type { LocalDate } from '../domain/date.ts'
import { type ExpiryStatus, daysUntilExpiry } from '../domain/expiry.ts'
import { BrandTag } from './BrandTag.tsx'

/** Nhãn hạn dùng: đỏ = hết hạn, cam = sắp hết hạn, xanh = còn hạn, xám = không theo dõi HSD. */
export function ExpiryTag({
  status,
  hsd,
  today,
}: {
  status: ExpiryStatus
  hsd: LocalDate | null
  today: LocalDate
}) {
  switch (status) {
    case 'HET_HAN':
      return (
        <BrandTag tone="red" icon={<CloseCircleOutlined />}>
          Hết hạn
        </BrandTag>
      )
    case 'SAP_HET_HAN':
      return (
        <BrandTag tone="orange" icon={<ClockCircleOutlined />}>
          {hsd ? `Còn ${daysUntilExpiry(hsd, today)} ngày` : 'Sắp hết hạn'}
        </BrandTag>
      )
    case 'CON_HAN':
      return (
        <BrandTag tone="green" icon={<CheckCircleOutlined />}>
          Còn hạn
        </BrandTag>
      )
    case 'KHONG_THEO_DOI':
      return (
        <BrandTag tone="neutral" icon={<MinusCircleOutlined />}>
          Không theo dõi HSD
        </BrandTag>
      )
  }
}
