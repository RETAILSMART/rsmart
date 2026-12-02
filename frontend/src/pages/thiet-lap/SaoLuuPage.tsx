/**
 * Sao lưu dữ liệu (CLAUDE.md §17) — chủ dự án chốt 18/11/2026: máy chủ sao lưu MongoDB lúc 01:30 mỗi đêm, MÃ HÓA bằng
 * khóa riêng trên máy, chép sang ổ ngoài / thư mục đồng bộ, giữ 14 bản hằng ngày + 8 bản Chủ nhật; nút "Sao lưu ngay".
 * Giữ thêm (chủ dự án chốt 18/11): mọi bản trong 48 giờ; bản tự tạo trước thao tác xóa / ghi đè dữ liệu giữ vĩnh viễn.
 */
import { Alert, App, Button, Card, Descriptions, Flex, Skeleton, Table, Typography } from 'antd'
import { API_BASE } from '../../api/client.ts'
import { useSaoLuu, useSaoLuuNgay } from '../../api/hooks.ts'
import type { SaoLuuBan } from '../../api/types.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DateText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'

const mb = (n: number) => `${(n / 1_048_576).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} MB`

/** Nhãn bản sao lưu tạo trước thao tác lớn (tên file `_truoc-<mã>`). */
const TRUOC_THAO_TAC: Record<string, string> = {
  'ban-that': 'chuyển chế độ bán thật',
  'tao-lai': 'tạo lại database',
  'khoi-phuc-ghi-de': 'khôi phục ghi đè',
}
export function SaoLuuPage() {
  const { message } = App.useApp()
  const q = useSaoLuu()
  const run = useSaoLuuNgay()
  const d = q.data
  return (
    <PageContainer
      title="Sao lưu dữ liệu"
      description="Máy chủ tự sao lưu toàn bộ dữ liệu cửa hàng mỗi đêm, mã hóa bằng khóa riêng, chép thêm một bản ra ổ ngoài."
    >
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <Skeleton active /> : null}
      {q.isSuccess && !d ? (
        <Alert
          type="info"
          showIcon
          title="Máy chủ chưa bật sao lưu — sao lưu chạy trên máy chủ (cd backend && npm start)."
        />
      ) : null}
      {d ? (
        <Flex vertical gap={16}>
          {d.lanCuoi && !d.lanCuoi.thanhCong ? (
            <Alert
              type="error"
              showIcon
              title="Lần sao lưu gần nhất bị lỗi"
              description={d.lanCuoi.thongBao}
            />
          ) : d.quaHan ? (
            <Alert type="error" showIcon title="Quá 26 giờ chưa có bản sao lưu mới" />
          ) : null}
          {d.thuMucNgoai && !d.thuMucNgoaiSanSang ? (
            <Alert
              type="warning"
              showIcon
              title="Chưa chép được ra ổ ngoài — kiểm tra ổ / thư mục đồng bộ đã cắm, đã mở chưa."
            />
          ) : null}
          <Card size="small" title="Trạng thái">
            <Descriptions size="small" column={{ xs: 1, md: 2 }}>
              <Descriptions.Item label="Tự động">
                {d.batTuDong ? `Mỗi đêm lúc ${d.lich} (giờ VN)` : 'Tắt (RSMART_BACKUP_SCHEDULE=off)'}
              </Descriptions.Item>
              <Descriptions.Item label="Lần kế tiếp">
                <DateText instant={d.lanTiepTheo} />
              </Descriptions.Item>
              <Descriptions.Item label="Bản mới nhất">
                <DateText instant={d.banMoiNhatLuc} />
              </Descriptions.Item>
              <Descriptions.Item label="Giữ lại">
                Mọi bản trong 48 giờ + {d.giu.ngay} bản hằng ngày + {d.giu.chuNhat} bản Chủ nhật gần nhất; bản
                tạo trước thao tác xóa / ghi đè dữ liệu giữ vĩnh viễn
              </Descriptions.Item>
              <Descriptions.Item label="Thư mục trên máy">
                <span className="rs-mono">{d.thuMuc}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Chép ra ngoài">
                {d.thuMucNgoai ? (
                  <span className="rs-mono">{d.thuMucNgoai}</span>
                ) : (
                  'Chưa cấu hình (RSMART_BACKUP_COPY_DIR)'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Mã khóa">
                <span className="rs-mono">{d.maKhoa}</span>
              </Descriptions.Item>
            </Descriptions>
            <Flex gap={8} align="center" wrap>
              <Button
                type="primary"
                loading={run.isPending || d.dangChay}
                onClick={() =>
                  run.mutate(undefined, {
                    onSuccess: () => void message.success('Đang sao lưu…'),
                    onError: (e) => void message.error(e instanceof Error ? e.message : String(e)),
                  })
                }
              >
                Sao lưu ngay
              </Button>
              {d.lanCuoi?.thanhCong ? (
                <Typography.Text type="secondary">{d.lanCuoi.thongBao}</Typography.Text>
              ) : null}
            </Flex>
          </Card>
          <Alert
            type="warning"
            showIcon
            title="Giữ khóa sao lưu ở nơi an toàn"
            description={
              <span>
                Bản sao lưu được mã hóa bằng khóa <b>RSMART_BACKUP_KEY</b> trong file{' '}
                <span className="rs-mono">backend/.env.local</span> (mã khóa{' '}
                <span className="rs-mono">{d.maKhoa}</span>). Chép khóa ra giấy hoặc trình quản lý mật khẩu —
                mất khóa là không khôi phục được dữ liệu. Khôi phục:{' '}
                <span className="rs-mono">cd backend && npm run khoi-phuc -- &lt;file .rsmb&gt;</span> (mặc
                định vào một database mới, không đụng dữ liệu đang chạy). Máy chủ đặt trên mạng: mỗi tuần bấm{' '}
                <b>Tải về</b> bản mới nhất, cất ở máy tại cửa hàng / ổ ngoài (file đã mã hóa, không có khóa
                thì không đọc được).
              </span>
            }
          />
          <Card size="small" title={`Bản sao lưu (${d.danhSach.length})`}>
            <Table<SaoLuuBan>
              size="small"
              rowKey="file"
              pagination={d.danhSach.length > 10 ? { pageSize: 10 } : false}
              dataSource={d.danhSach}
              columns={[
                { title: 'Thời điểm', dataIndex: 'taoLuc', render: (v: string) => <DateText instant={v} /> },
                {
                  title: 'File',
                  dataIndex: 'file',
                  render: (v: string, r) => (
                    <span>
                      <span className="rs-mono">{v}</span>
                      {r.truocThaoTac ? (
                        <BrandTag tone="orange">
                          Trước {TRUOC_THAO_TAC[r.truocThaoTac] ?? r.truocThaoTac} · giữ vĩnh viễn
                        </BrandTag>
                      ) : null}
                    </span>
                  ),
                },
                { title: 'Dung lượng', dataIndex: 'kichThuoc', align: 'right', render: (v: number) => mb(v) },
                {
                  title: 'Ổ ngoài',
                  dataIndex: 'daChepRaNgoai',
                  render: (v: boolean) => (
                    <BrandTag tone={v ? 'green' : 'neutral'}>{v ? 'Đã chép' : 'Chưa'}</BrandTag>
                  ),
                },
                {
                  title: '',
                  key: 'taiVe',
                  align: 'right',
                  render: (_: unknown, r) => (
                    <Typography.Link
                      href={`${API_BASE}/sao-luu/tai-ve?file=${encodeURIComponent(r.file)}`}
                      download={r.file}
                    >
                      Tải về
                    </Typography.Link>
                  ),
                },
              ]}
            />
          </Card>
        </Flex>
      ) : null}
    </PageContainer>
  )
}
