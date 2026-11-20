import { ENV } from '../config/env.ts'
import { type LocalDate, todayVN } from '../domain/date.ts'

/** Ngày nghiệp vụ hôm nay (giờ VN), hoặc ngày demo cố định nếu đặt VITE_DEMO_TODAY. */
export function useToday(): LocalDate {
  return todayVN(new Date(), ENV.demoToday)
}
