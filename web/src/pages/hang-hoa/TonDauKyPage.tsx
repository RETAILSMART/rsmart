/**
 * Tồn đầu kỳ khi bắt đầu bán thật — chủ dự án chốt 18/11/2026: tải file mẫu (.xlsx, đủ mọi mặt hàng), điền số đếm thực tế
 * theo lô / hạn sử dụng, tải lên (.xlsx / .csv), sửa lỗi từng dòng trên màn hình rồi ghi; ghi nhiều lần theo khu vực kệ.
 * Giá vốn trống = giá nhập gần nhất NCC chính → giá vốn tham khảo (ghi rõ nguồn). Khóa khi cửa hàng đã có hóa đơn.
 */
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Card,
  Flex,
  Input,
  InputNumber,
  Skeleton,
  Table,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import {
  taiMauTonDauKy,
  useDonViTinhList,
  useGhiTonDauKy,
  useKiemTraTonDauKy,
  useTonDauKy,
} from '../../api/hooks.ts'
import type { TonDauKyDong, TonDauKyDongKetQua } from '../../api/types.ts'
import { DateText, MoneyText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { parseCsv, readXlsx, xlsxFromRows } from '../../domain/bangTinh.ts'
import { normalizeVi } from '../../domain/text.ts'
import { TEMPLATE_HEADER, dateColumns, rowsFromTable } from '../../domain/tonDauKyFile.ts'

const NGUON: Record<string, string> = {
  NHAP_TAY: 'nhập',
  GIA_NHAP_NCC_CHINH: 'giá nhập NCC chính',
  GIA_VON_THAM_KHAO: 'giá vốn tham khảo',
}

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function TonDauKyPage() {
  const { message, modal } = App.useApp()
  const st = useTonDauKy()
  const units = useDonViTinhList()
  const check = useKiemTraTonDauKy()
  const save = useGhiTonDauKy()
  const [rows, setRows] = useState<TonDauKyDong[]>([])
  const [result, setResult] = useState<TonDauKyDongKetQua[]>([])
  const [ghiChu, setGhiChu] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const unitByName = useMemo(
    () => new Map((units.data ?? []).flatMap((u) => [[normalizeVi(u.tenDonVi), u.maDonVi] as const])),
    [units.data],
  )
  const errCount = result.filter((r) => Object.keys(r.loi).length).length
  const total = result.reduce((s, r) => s + r.thanhTien, 0)
  const err = (e: unknown) => void message.error(e instanceof Error ? e.message : String(e))

  const validate = (next: TonDauKyDong[]) => {
    setRows(next)
    if (!next.length) return setResult([])
    check.mutate(next, { onSuccess: setResult, onError: err })
  }

  const onFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer()
      const table = /\.csv$/i.test(file.name)
        ? parseCsv(new TextDecoder().decode(buf))
        : await readXlsx(buf, dateColumns)
      const r = rowsFromTable(table, unitByName)
      if (r.loi) return void message.error(r.loi)
      setFileName(file.name)
      message.info(`Đọc ${r.dong.length} dòng có số lượng (bỏ qua ${r.boQua} dòng trống)`)
      validate(r.dong)
    } catch (e) {
      err(e)
    }
  }

  const template = async () => {
    try {
      const sp = await taiMauTonDauKy()
      const bytes = xlsxFromRows(
        [
          TEMPLATE_HEADER,
          ...sp.map((s) => [
            s.maSKU,
            s.tenSanPham,
            s.maDonVi,
            null,
            null,
            null,
            null,
            s.theoDoiHanSuDung ? 'Có' : 'Không',
            s.giaVonMacDinh,
            null,
            null,
            s.giaBan,
          ]),
        ],
        'Ton dau ky',
      )
      download(bytes, 'ton_dau_ky_mau.xlsx')
    } catch (e) {
      err(e)
    }
  }

  const edit = (i: number, patch: Partial<TonDauKyDong>) => {
    const next = rows.map((r, k) => (k === i ? { ...r, ...patch } : r))
    validate(next)
  }

  const submit = () =>
    modal.confirm({
      title: `Ghi tồn đầu kỳ ${result.length} dòng?`,
      content: `Tạo ${result.length} lô hàng thật, tổng giá trị ${total.toLocaleString('vi-VN')} ₫ (phiếu nhập tồn đầu kỳ, không phát sinh công nợ / sổ quỹ). Có thể ghi thêm lần khác cho khu vực kệ khác.`,
      okText: 'Ghi tồn đầu kỳ',
      cancelText: 'Xem lại',
      onOk: async () => {
        try {
          const out = await save.mutateAsync({ dong: rows, ghiChu: ghiChu.trim() || null })
          message.success(`Đã ghi phiếu ${out.maPhieuNhap} (${out.soLo} lô)`)
          setRows([])
          setResult([])
          setFileName(null)
          setGhiChu('')
        } catch (e) {
          err(e)
        }
      },
    })

  const s = st.data
  return (
    <PageContainer
      title="Tồn đầu kỳ"
      description="Nhập số đếm thực tế trên kệ khi bắt đầu bán thật: tải file mẫu, điền số lượng / hạn sử dụng / giá vốn, tải lên, sửa lỗi rồi ghi."
    >
      {st.isError ? <QueryError error={st.error} onRetry={() => void st.refetch()} /> : null}
      {st.isPending ? <Skeleton active /> : null}
      {s ? (
        <Flex vertical gap={16}>
          {!s.duocNhap ? (
            <Alert
              type="info"
              showIcon
              title="Cửa hàng đã bán (đã có hóa đơn) — không nhập tồn đầu kỳ nữa"
              description={
                <span>
                  Thêm hàng bằng <Link to="/giao-dich/nhap-hang">Nhập hàng</Link>, chỉnh số lượng bằng{' '}
                  <Link to="/hang-hoa/kiem-kho">Kiểm kho</Link>.
                </span>
              }
            />
          ) : null}
          {s.soLoMoPhong > 0 ? (
            <Alert
              type="warning"
              showIcon
              title={`Database còn ${s.soLoMoPhong.toLocaleString('vi-VN')} lô hàng mô phỏng (dữ liệu demo)`}
              description="Trước khi bán thật, khởi tạo database chế độ bán thật (bỏ tồn mô phỏng): ./database/local/rsmart-mongo.sh init-db --ban-that — rồi nhập tồn đầu kỳ ở đây."
            />
          ) : null}
          <Typography.Text type="secondary">
            Đã có tồn: {s.soMatHangCoTon.toLocaleString('vi-VN')} /{' '}
            {s.soMatHangDangBan.toLocaleString('vi-VN')} mặt hàng đang kinh doanh.
          </Typography.Text>
          {s.duocNhap ? (
            <Card size="small" title="1. Tải file mẫu, điền số đếm, tải lên">
              <Flex gap={8} wrap align="center">
                <Button icon={<DownloadOutlined />} onClick={() => void template()}>
                  Tải file mẫu (.xlsx)
                </Button>
                <Upload
                  accept=".xlsx,.csv"
                  showUploadList={false}
                  beforeUpload={(f) => {
                    void onFile(f)
                    return false
                  }}
                >
                  <Button type="primary" icon={<UploadOutlined />}>
                    Chọn file đã điền (.xlsx / .csv)
                  </Button>
                </Upload>
                {fileName ? <Typography.Text type="secondary">{fileName}</Typography.Text> : null}
              </Flex>
              <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
                Chỉ điền dòng có hàng; mỗi hạn sử dụng khác nhau là một dòng (chép thêm dòng cùng mã hàng).
                Ngày ghi dd/mm/yyyy. Giá vốn để trống thì dùng cột "Giá vốn mặc định".
              </Typography.Paragraph>
              <Typography.Paragraph type="secondary" style={{ marginTop: 4, marginBottom: 0, fontSize: 12 }}>
                Cùng file có cột "Mã vạch thật (quét)" và "Giá bán (VND)" — tải lên ở{' '}
                <Link to="/hang-hoa/ma-vach-gia">Mã vạch & giá từ file</Link> (làm được cả sau khi đã bán).
              </Typography.Paragraph>
            </Card>
          ) : null}
          {result.length ? (
            <Card
              size="small"
              title={`2. Kiểm tra (${result.length} dòng${errCount ? ` · ${errCount} dòng lỗi` : ''})`}
              extra={
                <span>
                  Tổng giá trị: <MoneyText value={total} />
                </span>
              }
            >
              <Table<TonDauKyDongKetQua>
                size="small"
                rowKey="dong"
                loading={check.isPending}
                dataSource={result}
                pagination={result.length > 50 ? { pageSize: 50 } : false}
                scroll={{ x: 1200 }}
                rowClassName={(r) => (Object.keys(r.loi).length ? 'rs-row-error' : '')}
                columns={[
                  { title: '#', dataIndex: 'dong', width: 50 },
                  {
                    title: 'Mã hàng',
                    width: 150,
                    render: (_v, r) => (
                      <Tooltip title={r.loi.maHang}>
                        <Input
                          size="small"
                          defaultValue={rows[r.dong - 1]?.maHang}
                          status={r.loi.maHang ? 'error' : undefined}
                          onBlur={(e) =>
                            e.target.value !== rows[r.dong - 1]?.maHang &&
                            edit(r.dong - 1, { maHang: e.target.value })
                          }
                          aria-label={`Mã hàng dòng ${r.dong}`}
                        />
                      </Tooltip>
                    ),
                  },
                  {
                    title: 'Tên hàng',
                    dataIndex: 'tenSanPham',
                    width: 220,
                    render: (v: string | null) => v ?? '—',
                  },
                  {
                    title: 'Số lượng',
                    width: 140,
                    render: (_v, r) => (
                      <Tooltip title={r.loi.soLuong ?? r.loi.maDonVi}>
                        <Input
                          size="small"
                          defaultValue={rows[r.dong - 1]?.soLuong}
                          suffix={r.maDonVi ?? ''}
                          status={r.loi.soLuong || r.loi.maDonVi ? 'error' : undefined}
                          onBlur={(e) =>
                            e.target.value !== rows[r.dong - 1]?.soLuong &&
                            edit(r.dong - 1, { soLuong: e.target.value })
                          }
                          aria-label={`Số lượng dòng ${r.dong}`}
                        />
                      </Tooltip>
                    ),
                  },
                  {
                    title: 'Hạn sử dụng',
                    width: 140,
                    render: (_v, r) => (
                      <Tooltip title={r.loi.hanSuDung}>
                        <Input
                          size="small"
                          placeholder="dd/mm/yyyy"
                          defaultValue={rows[r.dong - 1]?.hanSuDung ?? ''}
                          status={r.loi.hanSuDung ? 'error' : undefined}
                          onBlur={(e) =>
                            (e.target.value || null) !== rows[r.dong - 1]?.hanSuDung &&
                            edit(r.dong - 1, { hanSuDung: e.target.value || null })
                          }
                          aria-label={`Hạn sử dụng dòng ${r.dong}`}
                        />
                      </Tooltip>
                    ),
                  },
                  {
                    title: 'Giá vốn',
                    width: 190,
                    render: (_v, r) => (
                      <Flex vertical>
                        <Tooltip title={r.loi.giaVon}>
                          <InputNumber<number>
                            size="small"
                            min={0}
                            style={{ width: 150 }}
                            value={rows[r.dong - 1]?.giaVon ?? undefined}
                            placeholder={
                              r.giaVon !== null ? r.giaVon.toLocaleString('vi-VN') : 'Nhập giá vốn'
                            }
                            status={r.loi.giaVon ? 'error' : undefined}
                            onBlur={(e) => {
                              const v = e.target.value.replace(/\D/g, '')
                              const n = v ? Number(v) : null
                              if (n !== (rows[r.dong - 1]?.giaVon ?? null)) edit(r.dong - 1, { giaVon: n })
                            }}
                            aria-label={`Giá vốn dòng ${r.dong}`}
                          />
                        </Tooltip>
                        {r.nguonGiaVon && r.nguonGiaVon !== 'NHAP_TAY' ? (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            mặc định: {NGUON[r.nguonGiaVon]}
                          </Typography.Text>
                        ) : null}
                      </Flex>
                    ),
                  },
                  {
                    title: 'Thành tiền',
                    dataIndex: 'thanhTien',
                    width: 120,
                    align: 'right',
                    render: (v: number) => <MoneyText value={v} />,
                  },
                  {
                    title: 'Lỗi',
                    render: (_v, r) =>
                      Object.values(r.loi).length ? (
                        <Flex vertical gap={2}>
                          {Object.values(r.loi).map((m) => (
                            <Tag key={m} color="red">
                              {m}
                            </Tag>
                          ))}
                        </Flex>
                      ) : (
                        <Tag color="green">Hợp lệ</Tag>
                      ),
                  },
                  {
                    title: '',
                    width: 60,
                    render: (_v, r) => (
                      <Button
                        size="small"
                        type="link"
                        danger
                        onClick={() => validate(rows.filter((_x, k) => k !== r.dong - 1))}
                      >
                        Bỏ
                      </Button>
                    ),
                  },
                ]}
              />
              <Flex gap={8} align="center" style={{ marginTop: 12 }} wrap>
                <Input
                  style={{ maxWidth: 360 }}
                  placeholder="Ghi chú (VD: kệ đồ uống, kho sau)"
                  value={ghiChu}
                  onChange={(e) => setGhiChu(e.target.value)}
                  aria-label="Ghi chú tồn đầu kỳ"
                />
                <Button
                  type="primary"
                  disabled={!!errCount || check.isPending || !result.length}
                  loading={save.isPending}
                  onClick={submit}
                >
                  Ghi tồn đầu kỳ
                </Button>
                {errCount ? (
                  <Typography.Text type="danger">Sửa {errCount} dòng lỗi trước khi ghi</Typography.Text>
                ) : null}
              </Flex>
            </Card>
          ) : null}
          {s.phieu.length ? (
            <Card size="small" title={`Đã ghi (${s.phieu.length} phiếu)`}>
              <Table
                size="small"
                rowKey="maPhieuNhap"
                pagination={s.phieu.length > 10 ? { pageSize: 10 } : false}
                dataSource={s.phieu}
                columns={[
                  {
                    title: 'Phiếu',
                    dataIndex: 'maPhieuNhap',
                    render: (v: string) => <Link to={`/giao-dich/nhap-hang/${v}`}>{v}</Link>,
                  },
                  {
                    title: 'Lúc',
                    dataIndex: 'thoiDiemNhap',
                    render: (v: string | null) => <DateText instant={v} />,
                  },
                  { title: 'Số dòng', dataIndex: 'soDong', align: 'right' },
                  {
                    title: 'Giá trị',
                    dataIndex: 'tongCong',
                    align: 'right',
                    render: (v: number) => <MoneyText value={v} />,
                  },
                ]}
              />
            </Card>
          ) : null}
        </Flex>
      ) : null}
    </PageContainer>
  )
}
