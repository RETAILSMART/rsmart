import { Button, Input, Radio, Select, Skeleton, Tree, type TreeDataNode, Typography } from 'antd'
import { type Key, useMemo, useState } from 'react'
import { useDanhMucList, useThuongHieuList } from '../../api/hooks.ts'
import type { DanhMuc, LocHanDung, LocTonKho } from '../../api/types.ts'
import { FilterSection } from '../../components/list/ListPageLayout.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { matchesQuery } from '../../domain/text.ts'

export interface HangHoaFilterValues {
  maDanhMuc?: string
  maThuongHieu?: string
  tonKho?: LocTonKho
  hanDung?: LocHanDung
  dangKinhDoanh?: boolean
}

/** Cây nhóm hàng; khi có từ khóa thì chỉ giữ nhánh có nhóm khớp (gõ không dấu được). */
function buildTree(list: DanhMuc[], keyword: string): TreeDataNode[] {
  const byParent = new Map<string | null, DanhMuc[]>()
  for (const d of list) byParent.set(d.maDanhMucCha, [...(byParent.get(d.maDanhMucCha) ?? []), d])
  const build = (parent: string | null): TreeDataNode[] =>
    (byParent.get(parent) ?? []).flatMap((d): TreeDataNode[] => {
      const children = build(d.maDanhMuc)
      if (keyword && !matchesQuery(d.tenDanhMuc, keyword) && children.length === 0) return []
      return [
        {
          key: d.maDanhMuc,
          title: (
            <span>
              {d.tenDanhMuc} <Typography.Text type="secondary">({d.soSanPham})</Typography.Text>
            </span>
          ),
          children: children.length ? children : undefined,
          isLeaf: d.laDanhMucLa,
        },
      ]
    })
  return build(null)
}

/** Mọi nút có con trong cây (để mở toàn bộ khi đang tìm). */
function parentKeys(nodes: TreeDataNode[]): Key[] {
  return nodes.flatMap((n) => (n.children?.length ? [n.key, ...parentKeys(n.children)] : []))
}

export function CategoryFilter({ value, onChange }: { value?: string; onChange: (ma?: string) => void }) {
  const danhMuc = useDanhMucList()
  const [keyword, setKeyword] = useState('')
  const tree = useMemo(() => buildTree(danhMuc.data ?? [], keyword.trim()), [danhMuc.data, keyword])
  const [expanded, setExpanded] = useState<Key[]>([])
  const parentOf = useMemo(
    () => new Map((danhMuc.data ?? []).map((d) => [d.maDanhMuc, d.maDanhMucCha])),
    [danhMuc.data],
  )
  // Nhóm đang chọn (từ URL) đổi → mở các nhóm cha MỘT LẦN để thấy được; sau đó người dùng vẫn thu gọn được
  const [expandedFor, setExpandedFor] = useState<string | undefined>()
  if (danhMuc.data && value !== expandedFor) {
    setExpandedFor(value)
    const ancestors: string[] = []
    for (let p = value ? parentOf.get(value) : null; p; p = parentOf.get(p)) ancestors.push(p)
    if (ancestors.length) setExpanded((prev) => [...new Set([...prev, ...ancestors])])
  }

  return (
    <FilterSection
      title="Nhóm hàng"
      extra={
        value ? (
          <Button
            type="link"
            size="small"
            onClick={() => onChange(undefined)}
            aria-label="Bỏ lọc nhóm hàng"
            style={{ padding: 0, height: 'auto' }}
          >
            Tất cả
          </Button>
        ) : null
      }
    >
      {danhMuc.isError ? (
        <QueryError
          compact
          title="Không tải được nhóm hàng"
          error={danhMuc.error}
          onRetry={() => void danhMuc.refetch()}
        />
      ) : !danhMuc.data ? (
        <Skeleton active paragraph={{ rows: 6 }} title={false} />
      ) : (
        <>
          <Input.Search
            allowClear
            size="small"
            placeholder="Tìm nhóm hàng"
            aria-label="Tìm nhóm hàng"
            onChange={(e) => setKeyword(e.target.value)}
            style={{ marginBottom: 8 }}
          />
          <Tree
            blockNode
            treeData={tree}
            selectedKeys={value ? [value] : []}
            expandedKeys={keyword.trim() ? parentKeys(tree) : expanded}
            onExpand={(keys) => {
              if (!keyword.trim()) setExpanded(keys)
            }}
            onSelect={(keys) => onChange(keys[0] === undefined ? undefined : String(keys[0]))}
            style={{ maxHeight: 340, overflowY: 'auto' }}
          />
        </>
      )}
    </FilterSection>
  )
}

export function HangHoaFilters({
  values,
  onChange,
}: {
  values: HangHoaFilterValues
  onChange: (patch: Partial<Record<keyof HangHoaFilterValues, string | boolean | undefined>>) => void
}) {
  const thuongHieu = useThuongHieuList()
  const active = Object.values(values).some((v) => v !== undefined)
  return (
    <>
      <CategoryFilter value={values.maDanhMuc} onChange={(maDanhMuc) => onChange({ maDanhMuc })} />

      <FilterSection title="Tồn kho">
        <Radio.Group
          aria-label="Lọc tồn kho"
          value={values.tonKho ?? ''}
          onChange={(e) => onChange({ tonKho: (e.target.value as string) || undefined })}
          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
          options={[
            { value: '', label: 'Tất cả' },
            { value: 'CON_HANG', label: 'Còn hàng bán được' },
            { value: 'HET_HANG', label: 'Hết hàng bán được' },
            { value: 'DUOI_DINH_MUC', label: 'Dưới định mức tồn' },
            { value: 'VUOT_DINH_MUC', label: 'Vượt định mức tồn' },
          ]}
        />
      </FilterSection>

      <FilterSection title="Hạn sử dụng">
        <Radio.Group
          aria-label="Lọc hạn sử dụng"
          value={values.hanDung ?? ''}
          onChange={(e) => onChange({ hanDung: (e.target.value as string) || undefined })}
          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
          options={[
            { value: '', label: 'Tất cả' },
            { value: 'CO_LO_HET_HAN', label: 'Có lô hết hạn chờ hủy' },
            { value: 'SAP_HET_HAN', label: 'Sắp hết hạn' },
            { value: 'KHONG_THEO_DOI', label: 'Không theo dõi HSD' },
          ]}
        />
      </FilterSection>

      <FilterSection title="Thương hiệu">
        <Select
          allowClear
          showSearch={{ optionFilterProp: 'search' }}
          aria-label="Lọc thương hiệu"
          placeholder="Chọn thương hiệu"
          loading={thuongHieu.isPending}
          value={values.maThuongHieu}
          onChange={(v?: string) => onChange({ maThuongHieu: v })}
          style={{ width: '100%' }}
          options={(thuongHieu.data ?? []).map((t) => ({
            value: t.maThuongHieu,
            label: `${t.tenThuongHieu} (${t.soSanPham})`,
            search: `${t.tenThuongHieu} ${t.maThuongHieu}`,
          }))}
        />
      </FilterSection>

      <FilterSection title="Trạng thái kinh doanh">
        <Radio.Group
          aria-label="Lọc trạng thái kinh doanh"
          value={values.dangKinhDoanh === undefined ? '' : String(values.dangKinhDoanh)}
          onChange={(e) => {
            const v = e.target.value as string
            onChange({ dangKinhDoanh: v === '' ? undefined : v === 'true' })
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
          options={[
            { value: '', label: 'Tất cả' },
            { value: 'true', label: 'Đang kinh doanh' },
            { value: 'false', label: 'Ngừng kinh doanh' },
          ]}
        />
      </FilterSection>

      {active ? (
        <Button
          block
          onClick={() =>
            onChange({
              maDanhMuc: undefined,
              maThuongHieu: undefined,
              tonKho: undefined,
              hanDung: undefined,
              dangKinhDoanh: undefined,
            })
          }
        >
          Xóa tất cả bộ lọc
        </Button>
      ) : null}
    </>
  )
}
