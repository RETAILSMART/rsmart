import { MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Button, Flex, Tooltip, Typography } from 'antd'
import { type ReactNode, useState } from 'react'
import { BRAND } from '../../app/brand.ts'
import { readJson, writeJson } from '../../lib/storage.ts'

const isBool = (v: unknown): v is boolean => typeof v === 'boolean'

/**
 * Khung chung của mọi trang danh sách (kiểu KiotViet):
 * bên trái là panel bộ lọc (thu gọn được, nhớ theo người xem) · bên phải là tiêu đề + thanh công cụ, banner,
 * thanh tổng hợp và bảng.
 */
export function ListPageLayout({
  title,
  storageKey,
  filters,
  toolbar,
  banner,
  summary,
  children,
}: {
  title: string
  storageKey: string
  filters?: ReactNode
  toolbar?: ReactNode
  banner?: ReactNode
  summary?: ReactNode
  children: ReactNode
}) {
  const key = `rsmart.locThuGon.${storageKey}`
  const [collapsed, setCollapsed] = useState(() => readJson(key, false, isBool))
  const toggle = () => {
    setCollapsed(!collapsed)
    writeJson(key, !collapsed)
  }
  return (
    <div style={{ maxWidth: 1800, margin: '0 auto' }}>
      <div className={`rs-list-layout${collapsed || !filters ? ' is-collapsed' : ''}`}>
        {filters ? (
          <aside aria-label="Bộ lọc" className="rs-list-filters">
            <Flex justify="space-between" align="center" style={{ minHeight: 40 }}>
              {collapsed ? null : (
                <Typography.Title level={4} style={{ margin: 0 }}>
                  {title}
                </Typography.Title>
              )}
              <Tooltip title={collapsed ? 'Mở bộ lọc' : 'Thu gọn bộ lọc'} placement="right">
                <Button
                  type="text"
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  aria-label={collapsed ? 'Mở bộ lọc' : 'Thu gọn bộ lọc'}
                  aria-expanded={!collapsed}
                  onClick={toggle}
                />
              </Tooltip>
            </Flex>
            {collapsed ? null : (
              <Flex vertical gap={12}>
                {filters}
              </Flex>
            )}
          </aside>
        ) : null}
        <section style={{ minWidth: 0 }}>
          <Flex
            justify="space-between"
            align="center"
            gap={12}
            wrap
            style={{ minHeight: 40, marginBottom: 12 }}
          >
            {collapsed || !filters ? (
              <Typography.Title level={4} style={{ margin: 0 }}>
                {title}
              </Typography.Title>
            ) : (
              <span />
            )}
            <Flex gap={8} wrap align="center">
              {toolbar}
            </Flex>
          </Flex>
          <Flex vertical gap={12}>
            {banner}
            {summary}
            {children}
          </Flex>
        </section>
      </div>
    </div>
  )
}

/** Một ô lọc trong panel trái. */
export function FilterSection({
  title,
  children,
  extra,
}: {
  title: string
  children: ReactNode
  extra?: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={title}
      style={{
        background: BRAND.surface,
        border: `1px solid ${BRAND.borderSecondary}`,
        borderRadius: 8,
        padding: '12px 12px 14px',
      }}
    >
      <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
        <Typography.Text strong>{title}</Typography.Text>
        {extra}
      </Flex>
      {children}
    </div>
  )
}

/** Thanh tổng hợp dưới thanh công cụ: các cặp nhãn – giá trị. */
export function SummaryBar({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; hidden?: boolean }>
}) {
  return (
    <Flex
      gap="4px 20px"
      wrap
      role="status"
      aria-label="Tổng hợp"
      style={{
        background: BRAND.surface,
        border: `1px solid ${BRAND.borderSecondary}`,
        borderRadius: 8,
        padding: '10px 16px',
      }}
    >
      {items
        .filter((i) => !i.hidden)
        .map((i) => (
          <span key={i.label}>
            <Typography.Text type="secondary">{i.label}: </Typography.Text>
            <Typography.Text strong>{i.value}</Typography.Text>
          </span>
        ))}
    </Flex>
  )
}
