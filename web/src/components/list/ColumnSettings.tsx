import { SettingOutlined } from '@ant-design/icons'
import { Button, Checkbox, Flex, Popover, Tooltip } from 'antd'
import type { useColumnVisibility } from './useColumnVisibility.ts'

/** Nút chọn cột hiển thị (giống KiotViet). */
export function ColumnSettings({ state }: { state: ReturnType<typeof useColumnVisibility> }) {
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      title="Cột hiển thị"
      content={
        <Flex vertical gap={6} style={{ minWidth: 200 }}>
          {state.options.map((o) => (
            <Checkbox
              key={o.key}
              checked={o.required || state.isVisible(o.key)}
              disabled={o.required}
              onChange={(e) => state.toggle(o.key, e.target.checked)}
            >
              {o.title}
            </Checkbox>
          ))}
          <Button
            type="link"
            size="small"
            onClick={state.reset}
            style={{ padding: 0, alignSelf: 'flex-start' }}
          >
            Về mặc định
          </Button>
        </Flex>
      }
    >
      <Tooltip title="Chọn cột hiển thị">
        <Button icon={<SettingOutlined />} aria-label="Chọn cột hiển thị" />
      </Tooltip>
    </Popover>
  )
}
