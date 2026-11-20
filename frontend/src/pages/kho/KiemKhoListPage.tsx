import { PlusOutlined } from '@ant-design/icons'
import { Button, Input, Radio, Table, type TableColumnsType, Typography } from 'antd'
import { Link, useNavigate } from 'react-router'
import { usePhieuKiemKhoList } from '../../api/hooks.ts'
import type { PhieuKiemKhoTomTat } from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText, QtyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { QueryError } from '../../components/QueryError.tsx'
import { TrangThaiPhieuTag } from './TrangThaiPhieuTag.tsx'

const TRANG_THAI = ['PHIEU_TAM', 'DA_CAN_BANG', 'DA_HUY'] as const

/** Danh sách phiếu kiểm kho (plan.md 2.5). */
export function KiemKhoListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const trangThai = enumParam(params, 'trangThai', TRANG_THAI)
  const q = params.get('q')?.trim() || undefined
  const list = usePhieuKiemKhoList({ pageSize: 20, currentItem: (page - 1) * 20, trangThai, q })
  const { can } = usePermissions()

  const columns: TableColumnsType<PhieuKiemKhoTomTat> = [
    {
      title: 'Mã phiếu',
      dataIndex: 'maPhieuKiemKho',
      width: 110,
      render: (v: string) => (
        <Link to={`/hang-hoa/kiem-kho/${v}`} onClick={(e) => e.stopPropagation()} className="rs-mono">
          {v}
        </Link>
      ),
    },
    {
      title: 'Thời gian tạo',
      dataIndex: 'thoiDiemTao',
      width: 150,
      render: (v: string) => <DateText instant={v} />,
    },
    {
      title: 'Ngày cân bằng',
      dataIndex: 'thoiDiemCanBang',
      width: 150,
      render: (v: string | null) => <DateText instant={v} />,
    },
    { title: 'Số dòng', dataIndex: 'soDong', align: 'right', width: 80 },
    { title: 'Dòng lệch', dataIndex: 'soDongLech', align: 'right', width: 90 },
    {
      title: 'Lệch tăng',
      dataIndex: 'tongChenhLechTang',
      align: 'right',
      width: 100,
      render: (v: string) => <QtyText value={v} />,
    },
    {
      title: 'Lệch giảm',
      dataIndex: 'tongChenhLechGiam',
      align: 'right',
      width: 100,
      render: (v: string) => <QtyText value={v} />,
    },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá trị lệch',
            dataIndex: 'tongGiaTriChenhLech',
            align: 'right' as const,
            width: 130,
            render: (v: number | undefined) => (v === undefined ? '—' : <MoneyText value={v} />),
          },
        ]
      : []),
    {
      title: 'Trạng thái',
      dataIndex: 'trangThai',
      width: 140,
      render: (v: string) => <TrangThaiPhieuTag trangThai={v} />,
    },
    { title: 'Ghi chú', dataIndex: 'ghiChu', ellipsis: true, render: (v: string | null) => v ?? '' },
  ]

  return (
    <ListPageLayout
      title="Kiểm kho"
      storageKey="kiem-kho"
      filters={
        <FilterSection title="Trạng thái">
          <Radio.Group
            aria-label="Lọc trạng thái phiếu"
            value={trangThai ?? ''}
            onChange={(e) => patch({ trangThai: (e.target.value as string) || undefined })}
            style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
            options={[
              { value: '', label: 'Tất cả' },
              { value: 'PHIEU_TAM', label: 'Phiếu tạm' },
              { value: 'DA_CAN_BANG', label: 'Đã cân bằng kho' },
              { value: 'DA_HUY', label: 'Đã hủy' },
            ]}
          />
        </FilterSection>
      }
      toolbar={
        <>
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo mã phiếu"
            aria-label="Tìm phiếu kiểm kho"
            style={{ width: 240 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/hang-hoa/kiem-kho/tao-moi')}
          >
            Kiểm kho
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<PhieuKiemKhoTomTat>
          className="rs-clickable-rows"
          rowKey="maPhieuKiemKho"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 1100 }}
          onRow={(r) => ({ onClick: () => navigate(`/hang-hoa/kiem-kho/${r.maPhieuKiemKho}`) })}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.meta.total ?? 0,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (p) => patch({ page: p > 1 ? p : undefined }),
          }}
          locale={{
            emptyText: list.isPending ? (
              ' '
            ) : (
              <EmptyState
                title={
                  <span>
                    Chưa có phiếu kiểm kho nào.
                    <Typography.Text type="secondary" style={{ display: 'block' }}>
                      Kiểm kho định kỳ giúp phát hiện hao hụt; chênh lệch được ghi vào thẻ kho.
                    </Typography.Text>
                  </span>
                }
                action={
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => navigate('/hang-hoa/kiem-kho/tao-moi')}
                  >
                    Tạo phiếu kiểm kho
                  </Button>
                }
              />
            ),
          }}
        />
      )}
    </ListPageLayout>
  )
}
