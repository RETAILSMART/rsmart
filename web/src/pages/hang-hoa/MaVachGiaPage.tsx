/**
 * Mã vạch thật & giá bán từ file (Phase 7 — chủ dự án chốt 18/11/2026: thêm cột vào file Excel đếm tồn). Tải file lên →
 * kiểm tra từng dòng (không ghi) → ghi tất cả hoặc không. Mã vạch thật thêm vào mã vạch phụ (giữ mã nội bộ); giá theo
 * đúng quy tắc giá + lịch sử giá; mặt hàng có giá trong file được đánh dấu "giá đã xác minh".
 */
import { UploadOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, Flex, Table, Tag, Typography, Upload } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router'
import { useGhiMaVachGia, useKiemTraMaVachGia } from '../../api/hooks.ts'
import type { MaVachGiaDong, MaVachGiaDongKetQua } from '../../api/types.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { MoneyText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { parseCsv, readXlsx } from '../../domain/bangTinh.ts'
import { COT_GIA_BAN, COT_MA_VACH_THAT, maVachGiaFromTable } from '../../domain/maVachGiaFile.ts'

const TEN_COT: Record<string, string> = {
  maHang: 'Mã hàng',
  maDonVi: 'Đơn vị',
  maVach: 'Mã vạch',
  giaBan: 'Giá bán',
}

export function MaVachGiaPage() {
  const { message, modal } = App.useApp()
  const { can } = usePermissions()
  const check = useKiemTraMaVachGia()
  const save = useGhiMaVachGia()
  const [rows, setRows] = useState<MaVachGiaDong[]>([])
  const [hang, setHang] = useState<number[]>([])
  const [result, setResult] = useState<MaVachGiaDongKetQua[]>([])
  const [fileName, setFileName] = useState<string | null>(null)
  const err = (e: unknown) => void message.error(e instanceof Error ? e.message : String(e))
  const loi = result.filter((r) => Object.keys(r.loi).length)
  const soMaVach = result.reduce((s, r) => s + r.maVachThem.length, 0)
  const soGia = result.filter((r) => r.giaMoi !== null).length
  const coGia = rows.some((r) => r.giaBan !== null)

  const onFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer()
      const table = /\.csv$/i.test(file.name) ? parseCsv(new TextDecoder().decode(buf)) : await readXlsx(buf)
      const r = maVachGiaFromTable(table)
      if (r.loi) return void message.error(r.loi)
      if (!r.dong.length)
        return void message.warning(`File chưa có dòng nào điền "${COT_MA_VACH_THAT}" hoặc "${COT_GIA_BAN}"`)
      setFileName(file.name)
      setRows(r.dong)
      setHang(r.hangExcel)
      check.mutate(r.dong, { onSuccess: setResult, onError: err })
    } catch (e) {
      err(e)
    }
  }

  const submit = () =>
    modal.confirm({
      title: `Ghi mã vạch & giá cho ${new Set(result.map((r) => r.maSKU)).size} mặt hàng?`,
      content: `Thêm ${soMaVach} mã vạch thật, cập nhật ${soGia} giá bán (giá đổi được ghi vào lịch sử giá; mặt hàng có giá trong file được đánh dấu đã xác minh).`,
      okText: 'Ghi',
      cancelText: 'Xem lại',
      onOk: async () => {
        try {
          const out = await save.mutateAsync(rows)
          message.success(
            `Đã ghi ${out.soMatHang} mặt hàng: ${out.soMaVachThem} mã vạch, ${out.soGiaDoi} giá đổi, ${out.soGiaXacMinh} giá đã xác minh`,
          )
          setRows([])
          setHang([])
          setResult([])
          setFileName(null)
        } catch (e) {
          err(e)
        }
      },
    })

  return (
    <PageContainer
      title="Mã vạch & giá từ file"
      description="Thêm mã vạch in trên bao bì và xác nhận giá bán hàng loạt từ file Excel đếm tồn (cột “Mã vạch thật (quét)” và “Giá bán (VND)”)."
    >
      <Flex vertical gap={16}>
        <Card size="small" title="1. Chọn file đã điền">
          <Flex gap={8} wrap align="center">
            <Upload
              accept=".xlsx,.csv"
              showUploadList={false}
              beforeUpload={(f) => {
                void onFile(f)
                return false
              }}
            >
              <Button type="primary" icon={<UploadOutlined />}>
                Chọn file (.xlsx / .csv)
              </Button>
            </Upload>
            {fileName ? <Typography.Text type="secondary">{fileName}</Typography.Text> : null}
          </Flex>
          <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
            File mẫu: <Link to="/hang-hoa/ton-dau-ky">Tồn đầu kỳ</Link> › Tải file mẫu (cùng file với số đếm).
            Quét mã trên bao bì vào cột “{COT_MA_VACH_THAT}” — nhiều mã thì cách nhau bằng dấu chấm phẩy. Giá
            bán theo cột “Đơn vị” của dòng; để trống = giữ giá cũ. Mã vạch nội bộ vẫn giữ để in tem.
          </Typography.Paragraph>
        </Card>
        {coGia && !can('GIA_BAN_SUA') ? (
          <Alert
            type="warning"
            showIcon
            title="Vai trò của bạn không sửa được giá bán — bỏ cột giá hoặc nhờ quản lý ghi."
          />
        ) : null}
        {result.length ? (
          <Card
            size="small"
            title={`2. Kiểm tra (${result.length} dòng${loi.length ? ` · ${loi.length} dòng lỗi` : ''})`}
            extra={
              <Button
                type="primary"
                disabled={!!loi.length || check.isPending || (coGia && !can('GIA_BAN_SUA'))}
                loading={save.isPending}
                onClick={submit}
              >
                Ghi
              </Button>
            }
          >
            {loi.length ? (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 8 }}
                title={`${loi.length} dòng lỗi — sửa trong file (đúng số hàng Excel ở cột đầu) rồi chọn lại file. Chưa ghi dòng nào.`}
              />
            ) : null}
            <Table<MaVachGiaDongKetQua>
              size="small"
              rowKey="dong"
              loading={check.isPending}
              dataSource={loi.length ? [...loi, ...result.filter((r) => !Object.keys(r.loi).length)] : result}
              pagination={result.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
              scroll={{ x: 'max-content' }}
              rowClassName={(r) => (Object.keys(r.loi).length ? 'rs-row-error' : '')}
              columns={[
                {
                  title: 'Hàng Excel',
                  key: 'hang',
                  width: 90,
                  render: (_v, r) => hang[r.dong] ?? r.dong + 1,
                },
                {
                  title: 'Mặt hàng',
                  key: 'sp',
                  render: (_v, r) =>
                    r.maSKU ? (
                      <span>
                        <Typography.Text code>{r.maSKU}</Typography.Text> {r.tenSanPham}
                      </span>
                    ) : (
                      rows[r.dong]?.maHang
                    ),
                },
                { title: 'Đơn vị', dataIndex: 'maDonVi', width: 80 },
                {
                  title: 'Mã vạch thêm',
                  key: 'mv',
                  render: (_v, r) =>
                    r.maVachThem.length
                      ? r.maVachThem.map((c) => <Tag key={c}>{c}</Tag>)
                      : rows[r.dong]?.maVach
                        ? '(đã có)'
                        : '—',
                },
                {
                  title: 'Giá bán',
                  key: 'gia',
                  align: 'right',
                  render: (_v, r) =>
                    r.giaMoi === null || r.giaMoi < 0 ? (
                      '—'
                    ) : r.giaCu === r.giaMoi ? (
                      <span>
                        <MoneyText value={r.giaMoi} /> <Tag color="success">xác nhận</Tag>
                      </span>
                    ) : (
                      <span>
                        {r.giaCu !== null ? (
                          <Typography.Text delete type="secondary">
                            <MoneyText value={r.giaCu} />
                          </Typography.Text>
                        ) : null}{' '}
                        <MoneyText value={r.giaMoi} />
                      </span>
                    ),
                },
                {
                  title: 'Lỗi',
                  key: 'loi',
                  render: (_v, r) =>
                    Object.entries(r.loi).map(([k, v]) => (
                      <div key={k}>
                        <Typography.Text type="danger">
                          {TEN_COT[k] ?? k}: {v}
                        </Typography.Text>
                      </div>
                    )),
                },
              ]}
            />
          </Card>
        ) : null}
      </Flex>
    </PageContainer>
  )
}
