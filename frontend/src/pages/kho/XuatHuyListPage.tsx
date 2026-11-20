import { PlusOutlined } from '@ant-design/icons'
import { Button, Input, Radio, Table, type TableColumnsType, Typography } from 'antd'
import { Link, useNavigate } from 'react-router'
import { usePhieuXuatHuyList } from '../../api/hooks.ts'
import type { LyDoXuatHuy, PhieuXuatHuyTomTat } from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { EmptyState } from '../../components/EmptyState.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { FilterSection, ListPageLayout } from '../../components/list/ListPageLayout.tsx'
import { enumParam, intParam, useSearchParamState } from '../../components/list/useSearchParamState.ts'
import { QueryError } from '../../components/QueryError.tsx'
import { LY_DO_LABEL } from './docRules.ts'
import { TrangThaiPhieuTag } from './TrangThaiPhieuTag.tsx'

const TRANG_THAI = ['PHIEU_TAM', 'HOAN_THANH', 'DA_HUY'] as const

/** Danh sách phiếu xuất hủy (plan.md 2.6). */
export function XuatHuyListPage() {
  const navigate = useNavigate()
  const [params, patch] = useSearchParamState()
  const page = intParam(params, 'page', 1)
  const trangThai = enumParam(params, 'trangThai', TRANG_THAI)
  const q = params.get('q')?.trim() || undefined
  const list = usePhieuXuatHuyList({ pageSize: 20, currentItem: (page - 1) * 20, trangThai, q })
  const { can } = usePermissions()

  const columns: TableColumnsType<PhieuXuatHuyTomTat> = [
    {
      title: 'Mã phiếu',
      dataIndex: 'maPhieuXuatHuy',
      width: 110,
      render: (v: string) => (
        <Link to={`/hang-hoa/xuat-huy/${v}`} onClick={(e) => e.stopPropagation()} className="rs-mono">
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
    { title: 'Lý do', dataIndex: 'lyDo', width: 110, render: (v: LyDoXuatHuy) => LY_DO_LABEL[v] },
    { title: 'Số dòng', dataIndex: 'soDong', align: 'right', width: 80 },
    ...(can('GIA_VON_XEM')
      ? [
          {
            title: 'Giá trị hủy',
            dataIndex: 'tongGiaTri',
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
      title="Xuất hủy"
      storageKey="xuat-huy"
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
              { value: 'HOAN_THANH', label: 'Hoàn thành' },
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
            aria-label="Tìm phiếu xuất hủy"
            style={{ width: 240 }}
            onSearch={(v) => patch({ q: v.trim() || undefined })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/hang-hoa/xuat-huy/tao-moi')}
          >
            Xuất hủy
          </Button>
        </>
      }
    >
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <Table<PhieuXuatHuyTomTat>
          className="rs-clickable-rows"
          rowKey="maPhieuXuatHuy"
          columns={columns}
          dataSource={list.data?.data ?? []}
          loading={list.isFetching}
          scroll={{ x: 900 }}
          onRow={(r) => ({ onClick: () => navigate(`/hang-hoa/xuat-huy/${r.maPhieuXuatHuy}`) })}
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
                    Chưa có phiếu xuất hủy nào.
                    <Typography.Text type="secondary" style={{ display: 'block' }}>
                      Lượng hủy theo lý do (hết hạn, hỏng) là số liệu đo hiệu quả đề xuất giảm giá và nhập
                      hàng của AI.
                    </Typography.Text>
                  </span>
                }
                action={
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => navigate('/hang-hoa/xuat-huy/tao-moi')}
                  >
                    Tạo phiếu xuất hủy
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
