/**
 * Sổ quỹ › Đối soát chuyển khoản (DMC-28, chủ dự án chốt 19/11/2026 — phương án A): tải file sao kê ngân hàng (.xlsx /
 * .csv, đọc trong trình duyệt) → ghép với phiếu thu chuyển khoản → xác nhận → ghi. Tab "Tình trạng": phiếu đã / chưa thấy
 * tiền theo ngày, tiền vào không thuộc chứng từ.
 */
import { CloudDownloadOutlined, SyncOutlined, UploadOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Card,
  DatePicker,
  Flex,
  Input,
  Select,
  Space,
  Table,
  type TableColumnsType,
  Tabs,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client.ts'
import { useDoiSoatTinhTrang, useGhiDoiSoat, useKiemTraSaoKe } from '../../api/hooks.ts'
import { layGiaoDichSePay, useDongBoSePay, useTrangThaiSePay } from '../../api/sepay.ts'
import type {
  DoiSoatDongKetQua,
  DoiSoatKiemTra,
  DongSaoKeBody,
  PhieuChuyenKhoanView,
  QuyetDinhDoiSoat,
} from '../../api/types.ts'
import { NHOM_THU_CHI_LABEL } from '../../app/labels.ts'
import { useToday } from '../../app/useToday.ts'
import { usePermissions } from '../../auth/usePermissions.ts'
import { BrandTag } from '../../components/BrandTag.tsx'
import { DateText, MoneyText } from '../../components/format.tsx'
import { PageContainer } from '../../components/PageContainer.tsx'
import { QueryError } from '../../components/QueryError.tsx'
import { addDays, formatInstant } from '../../domain/date.ts'
import { parseCsv, readXlsx } from '../../domain/bangTinh.ts'
import { type CotMap, type CotSaoKe, docSaoKe, duCot, nhanCot, timTieuDe } from '../../domain/saoKe.ts'

const KET_QUA: Record<
  DoiSoatDongKetQua['ketQua'],
  { tone: 'green' | 'orange' | 'red' | 'neutral'; text: string }
> = {
  KHOP: { tone: 'green', text: 'Khớp (mã RSM)' },
  GOI_Y: { tone: 'orange', text: 'Gợi ý theo số tiền' },
  LECH_SO_TIEN: { tone: 'red', text: 'Có mã nhưng lệch tiền' },
  KHONG_RO: { tone: 'red', text: 'Không rõ chứng từ' },
  DA_DOI_SOAT: { tone: 'neutral', text: 'Đã đối soát trước' },
}

const COT_LABEL: Record<Exclude<CotSaoKe, 'ghiNo' | 'loai'>, string> = {
  ngay: 'Ngày giao dịch',
  ghiCo: 'Số tiền ghi có (tiền vào)',
  soTien: 'Số tiền (nếu không có cột ghi có)',
  noiDung: 'Nội dung',
  thamChieu: 'Số tham chiếu (tùy chọn)',
}

interface QuyetDinh {
  quyetDinh: QuyetDinhDoiSoat
  maPhieu: string | null
  ghiChu: string
}

const macDinh = (d: DoiSoatDongKetQua): QuyetDinh =>
  d.ketQua === 'KHOP'
    ? { quyetDinh: 'KHOP', maPhieu: d.phieu?.maPhieu ?? null, ghiChu: '' }
    : d.ketQua === 'GOI_Y'
      ? { quyetDinh: 'KHOP_TAY', maPhieu: d.phieu?.maPhieu ?? null, ghiChu: '' }
      : { quyetDinh: 'BO_QUA', maPhieu: null, ghiChu: '' }

/** "Lấy từ SePay": số ngày gần nhất (gồm hôm nay). */
const SO_NGAY_SEPAY = 7
const TEN_NGUON_SEPAY = 'SePay'

const phieuText = (p: PhieuChuyenKhoanView) =>
  `${p.maChungTu ?? p.maPhieu} · ${p.soTien.toLocaleString('vi-VN')} ₫ · ${NHOM_THU_CHI_LABEL[p.nhomThuChi]}`

function TaiSaoKe({ onDone }: { onDone: () => void }) {
  const { message } = App.useApp()
  const today = useToday()
  const kiemTra = useKiemTraSaoKe()
  const ghi = useGhiDoiSoat()
  const sePay = useTrangThaiSePay().data
  const dongBo = useDongBoSePay()
  const [dangLaySePay, setDangLaySePay] = useState(false)
  const [table, setTable] = useState<string[][] | null>(null)
  const [tenFile, setTenFile] = useState<string | null>(null)
  const [hangTieuDe, setHangTieuDe] = useState(0)
  const [cot, setCot] = useState<CotMap>({})
  const [kq, setKq] = useState<DoiSoatKiemTra | null>(null)
  const [qd, setQd] = useState<Record<number, QuyetDinh>>({})
  const [loiDoc, setLoiDoc] = useState<string | null>(null)

  const chonFile = async (f: File) => {
    setKq(null)
    setLoiDoc(null)
    setTenFile(f.name)
    try {
      const t = /\.csv$/i.test(f.name) ? parseCsv(await f.text()) : await readXlsx(await f.arrayBuffer())
      setTable(t)
      const h = timTieuDe(t)
      setHangTieuDe(h?.hang ?? 0)
      setCot(h?.cot ?? nhanCot(t[0] ?? []))
      if (h) await xemTruoc(t, h.hang, h.cot)
      else setLoiDoc('Không tự nhận được cột — chọn hàng tiêu đề và các cột bên dưới rồi bấm "Đọc lại".')
    } catch (e) {
      setLoiDoc(e instanceof Error ? e.message : String(e))
    }
  }

  const xemTruoc = async (t: string[][], hang: number, c: CotMap) => {
    const r = docSaoKe(t, hang, c)
    if (r.loiHang.length) setLoiDoc(r.loiHang.map((x) => `Hàng ${x.hang}: ${x.loi}`).join(' · '))
    if (!r.dong.length) {
      setLoiDoc('Không có dòng tiền vào nào trong file (kiểm tra cột ghi có / số tiền).')
      return
    }
    await xemTruocDong(r.dong)
  }

  /** SePay: lấy tiền vào N ngày gần nhất → cùng luồng xem trước như file sao kê. */
  const layTuSePay = async () => {
    setKq(null)
    setTable(null)
    setLoiDoc(null)
    setTenFile(TEN_NGUON_SEPAY)
    setDangLaySePay(true)
    try {
      const dong = await layGiaoDichSePay(addDays(today, -(SO_NGAY_SEPAY - 1)), today)
      if (!dong.length) setLoiDoc(`SePay chưa có tiền vào nào trong ${SO_NGAY_SEPAY} ngày gần nhất.`)
      else await xemTruocDong(dong)
    } catch (e) {
      setLoiDoc(e instanceof ApiError ? e.message : String(e))
    } finally {
      setDangLaySePay(false)
    }
  }

  const dongBoNgay = async () => {
    try {
      const r = await dongBo.mutateAsync()
      message.success(`SePay: ${r.giaoDichMoi} giao dịch mới · tự đối soát ${r.daDoiSoat} phiếu`)
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : String(e))
    }
  }

  const xemTruocDong = async (dong: DongSaoKeBody[]) => {
    try {
      const out = await kiemTra.mutateAsync(dong)
      setKq(out)
      setQd(Object.fromEntries(out.dong.map((d) => [d.hang, macDinh(d)])))
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : String(e))
    }
  }

  const ghiDoiSoat = async () => {
    if (!kq) return
    try {
      const r = await ghi.mutateAsync({
        tenFile,
        nguon: tenFile === TEN_NGUON_SEPAY ? 'SEPAY' : 'SAO_KE',
        dong: kq.dong
          .filter((d) => d.ketQua !== 'DA_DOI_SOAT')
          .map((d) => {
            const x = qd[d.hang] ?? macDinh(d)
            return {
              hang: d.hang,
              ngay: d.ngay,
              thoiDiem: d.thoiDiem,
              soTien: d.soTien,
              noiDung: d.noiDung,
              maThamChieu: d.maThamChieu,
              quyetDinh: x.quyetDinh,
              maPhieu: x.quyetDinh === 'KHOP_TAY' || x.quyetDinh === 'KHOP' ? x.maPhieu : null,
              ghiChu: x.ghiChu.trim() || null,
            }
          }),
      })
      message.success(
        `Đã đối soát: ${r.soKhop} khớp, ${r.soKhopTay} ghép tay, ${r.soKhongKhop} không thuộc chứng từ, ${r.soBoQua} bỏ qua`,
      )
      setKq(null)
      setTable(null)
      onDone()
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : String(e))
    }
  }

  const header = table?.[hangTieuDe] ?? []
  const cotOptions = header.map((h, i) => ({
    value: i,
    label: `${String.fromCharCode(65 + (i % 26))}: ${h || '(trống)'}`,
  }))
  const choGhep = kq?.phieuChuaKhop ?? []
  const columns: TableColumnsType<DoiSoatDongKetQua> = [
    { title: 'Hàng', dataIndex: 'hang', width: 60 },
    {
      title: 'Ngày',
      width: 120,
      render: (_: unknown, d) =>
        d.thoiDiem ? <DateText instant={d.thoiDiem} /> : <DateText date={d.ngay} />,
    },
    {
      title: 'Số tiền',
      dataIndex: 'soTien',
      width: 110,
      align: 'right',
      render: (v: number) => <MoneyText value={v} />,
    },
    { title: 'Nội dung', dataIndex: 'noiDung', ellipsis: true },
    {
      title: 'Kết quả',
      width: 170,
      render: (_: unknown, d) => (
        <span>
          <BrandTag tone={KET_QUA[d.ketQua].tone}>{KET_QUA[d.ketQua].text}</BrandTag>
          {d.phieu ? (
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
              {phieuText(d.phieu)}
            </Typography.Text>
          ) : null}
        </span>
      ),
    },
    {
      title: 'Xử lý',
      width: 300,
      render: (_: unknown, d) => {
        if (d.ketQua === 'DA_DOI_SOAT') return <Typography.Text type="secondary">Bỏ qua</Typography.Text>
        const x = qd[d.hang] ?? macDinh(d)
        const set = (p: Partial<QuyetDinh>) => setQd((m) => ({ ...m, [d.hang]: { ...x, ...p } }))
        const ungVien = [
          ...(d.phieu ? [d.phieu] : []),
          ...choGhep.filter((p) => p.soTien === d.soTien && p.maPhieu !== d.phieu?.maPhieu),
        ]
        return (
          <Flex vertical gap={4}>
            <Select
              size="small"
              value={x.quyetDinh}
              aria-label={`Xử lý hàng ${d.hang}`}
              onChange={(v: QuyetDinhDoiSoat) =>
                set({ quyetDinh: v, maPhieu: v === 'KHOP_TAY' ? (ungVien[0]?.maPhieu ?? null) : x.maPhieu })
              }
              options={[
                ...(d.ketQua === 'KHOP' ? [{ value: 'KHOP', label: 'Khớp' }] : []),
                { value: 'KHOP_TAY', label: 'Ghép với phiếu…', disabled: !ungVien.length },
                { value: 'KHONG_KHOP', label: 'Không thuộc chứng từ (ghi chú)' },
                { value: 'BO_QUA', label: 'Bỏ qua lần này' },
              ]}
            />
            {x.quyetDinh === 'KHOP_TAY' ? (
              <Select
                size="small"
                value={x.maPhieu ?? undefined}
                aria-label={`Phiếu ghép hàng ${d.hang}`}
                onChange={(v: string) => set({ maPhieu: v })}
                options={ungVien.map((p) => ({ value: p.maPhieu, label: phieuText(p) }))}
              />
            ) : null}
            {x.quyetDinh === 'KHONG_KHOP' ? (
              <Input
                size="small"
                value={x.ghiChu}
                placeholder="Lý do: khách trả nợ, chuyển nhầm…"
                aria-label={`Ghi chú hàng ${d.hang}`}
                onChange={(e) => set({ ghiChu: e.target.value })}
              />
            ) : null}
          </Flex>
        )
      },
    },
  ]

  return (
    <Flex vertical gap={12}>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
        Tải sao kê tài khoản nhận tiền từ ứng dụng / internet banking (Excel hoặc CSV). Hóa đơn thanh toán
        bằng mã VietQR trên POS có nội dung <Typography.Text code>RSM xxxxxxxx</Typography.Text> → tự khớp.
        File đọc ngay trên máy, chỉ các dòng tiền vào được gửi lên máy chủ.
      </Typography.Paragraph>
      <Space wrap>
        <Button
          icon={<UploadOutlined />}
          onClick={() => document.getElementById('rs-sao-ke-file')?.click()}
          loading={kiemTra.isPending}
        >
          Chọn file sao kê (.xlsx / .csv)
        </Button>
        <input
          id="rs-sao-ke-file"
          type="file"
          accept=".xlsx,.csv"
          aria-label="File sao kê"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void chonFile(f)
            e.target.value = ''
          }}
        />
        {sePay?.bat ? (
          <>
            <Button icon={<CloudDownloadOutlined />} onClick={() => void layTuSePay()} loading={dangLaySePay}>
              Lấy từ SePay ({SO_NGAY_SEPAY} ngày)
            </Button>
            <Button icon={<SyncOutlined />} onClick={() => void dongBoNgay()} loading={dongBo.isPending}>
              Đồng bộ &amp; tự đối soát ngay
            </Button>
          </>
        ) : null}
        {tenFile ? <Typography.Text type="secondary">{tenFile}</Typography.Text> : null}
      </Space>
      {sePay?.bat ? (
        <Alert
          type={sePay.loiCuoi ? 'warning' : 'success'}
          showIcon
          title={
            sePay.loiCuoi
              ? `SePay: ${sePay.loiCuoi}`
              : 'SePay đang bật — tiền chuyển khoản có mã RSM + đúng số tiền được máy chủ tự đối soát (vài phút sau khi bán).'
          }
          description={
            sePay.lanDongBoCuoi || sePay.lanWebhookCuoi
              ? [
                  sePay.lanDongBoCuoi ? `Đồng bộ lần cuối ${formatInstant(sePay.lanDongBoCuoi)}` : null,
                  sePay.lanWebhookCuoi ? `webhook lần cuối ${formatInstant(sePay.lanWebhookCuoi)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') +
                '. Khoản không tự khớp (khách trả nợ, chuyển nhầm…): bấm "Lấy từ SePay" để xử lý.'
              : 'Khoản không tự khớp (khách trả nợ, chuyển nhầm…): bấm "Lấy từ SePay" để xử lý.'
          }
        />
      ) : null}
      {loiDoc ? <Alert type="warning" showIcon title={loiDoc} /> : null}
      {table && !kq ? (
        <Card size="small" title="Chọn cột của sao kê">
          <Flex wrap gap={12}>
            <label>
              Hàng tiêu đề{' '}
              <Select
                size="small"
                value={hangTieuDe}
                style={{ width: 280 }}
                aria-label="Hàng tiêu đề"
                onChange={(v: number) => {
                  setHangTieuDe(v)
                  setCot(nhanCot(table[v] ?? []))
                }}
                options={table.slice(0, 40).map((r, i) => ({
                  value: i,
                  label: `Hàng ${i + 1}: ${r.filter(Boolean).slice(0, 4).join(' | ')}`,
                }))}
              />
            </label>
            {(Object.keys(COT_LABEL) as Array<keyof typeof COT_LABEL>).map((k) => (
              <label key={k}>
                {COT_LABEL[k]}{' '}
                <Select
                  size="small"
                  allowClear
                  value={cot[k]}
                  style={{ width: 220 }}
                  aria-label={COT_LABEL[k]}
                  onChange={(v: number | undefined) => setCot((c) => ({ ...c, [k]: v }))}
                  options={cotOptions}
                />
              </label>
            ))}
          </Flex>
          <Button
            style={{ marginTop: 8 }}
            type="primary"
            disabled={!duCot(cot)}
            onClick={() => void xemTruoc(table, hangTieuDe, cot)}
          >
            Đọc lại
          </Button>
        </Card>
      ) : null}
      {kq ? (
        <>
          <Typography.Text>
            Sao kê{' '}
            {kq.tuNgay === kq.denNgay ? (
              <DateText date={kq.tuNgay} />
            ) : (
              <>
                <DateText date={kq.tuNgay} /> – <DateText date={kq.denNgay} />
              </>
            )}
            : {kq.dong.length} dòng tiền vào · phiếu chuyển khoản chưa thấy tiền:{' '}
            <Typography.Text type={kq.phieuChuaKhop.length ? 'danger' : 'secondary'}>
              {kq.phieuChuaKhop.length}
            </Typography.Text>
          </Typography.Text>
          <Table<DoiSoatDongKetQua>
            size="small"
            rowKey="hang"
            columns={columns}
            dataSource={kq.dong}
            pagination={{ pageSize: 50, hideOnSinglePage: true }}
            scroll={{ x: 1000 }}
          />
          {kq.phieuChuaKhop.length ? (
            <Alert
              type="warning"
              showIcon
              title="Phiếu chuyển khoản trong khoảng ngày sao kê chưa thấy tiền"
              description={kq.phieuChuaKhop.map(phieuText).join(' · ')}
            />
          ) : null}
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setKq(null)}>Bỏ</Button>
            <Button type="primary" loading={ghi.isPending} onClick={() => void ghiDoiSoat()}>
              Ghi đối soát
            </Button>
          </Flex>
        </>
      ) : null}
    </Flex>
  )
}

function TinhTrang() {
  const today = useToday()
  const [range, setRange] = useState<[string, string]>([addDays(today, -6), today])
  const q = useDoiSoatTinhTrang(range[0], range[1])
  const d = q.data
  return (
    <Flex vertical gap={12}>
      <DatePicker.RangePicker
        value={[dayjs(range[0]), dayjs(range[1])]}
        format="DD/MM/YYYY"
        allowClear={false}
        aria-label="Khoảng ngày"
        onChange={(v) => v?.[0] && v[1] && setRange([v[0].format('YYYY-MM-DD'), v[1].format('YYYY-MM-DD')])}
      />
      {q.isError ? <QueryError error={q.error} onRetry={() => void q.refetch()} /> : null}
      {d ? (
        <>
          <Typography.Text aria-label="Tổng hợp đối soát">
            Phiếu chuyển khoản <strong>{d.tongHop.soPhieu}</strong> · đã khớp sao kê{' '}
            <strong>{d.tongHop.daKhop}</strong> ·{' '}
            <Typography.Text type={d.tongHop.chuaKhop ? 'danger' : 'secondary'}>
              chưa thấy tiền <strong>{d.tongHop.chuaKhop}</strong> (
              <MoneyText value={d.tongHop.tienChuaKhop} />)
            </Typography.Text>
          </Typography.Text>
          <Table
            size="small"
            rowKey="maPhieu"
            dataSource={d.phieu}
            pagination={{ pageSize: 50, hideOnSinglePage: true }}
            columns={[
              {
                title: 'Thời điểm',
                dataIndex: 'thoiDiem',
                width: 150,
                render: (v: string) => <DateText instant={v} />,
              },
              {
                title: 'Phiếu',
                dataIndex: 'maPhieu',
                width: 100,
                render: (v: string) => <span className="rs-mono">{v}</span>,
              },
              {
                title: 'Chứng từ',
                dataIndex: 'maChungTu',
                width: 100,
                render: (v: string | null) => v ?? '—',
              },
              {
                title: 'Nhóm',
                dataIndex: 'nhomThuChi',
                width: 150,
                render: (v: PhieuChuyenKhoanView['nhomThuChi']) => NHOM_THU_CHI_LABEL[v],
              },
              {
                title: 'Số tiền',
                dataIndex: 'soTien',
                width: 110,
                align: 'right',
                render: (v: number) => <MoneyText value={v} />,
              },
              {
                title: 'Đối soát',
                render: (_: unknown, p) =>
                  p.ketQua ? (
                    <span>
                      <BrandTag tone="green">
                        {p.ketQua === 'KHOP' ? 'Đã khớp' : 'Đã ghép tay'}
                        {p.nguonDoiSoat === 'SEPAY' ? ' · SePay' : ''}
                      </BrandTag>{' '}
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {p.maThamChieuNganHang ?? ''}
                      </Typography.Text>
                    </span>
                  ) : (
                    <BrandTag tone="red">Chưa thấy tiền</BrandTag>
                  ),
              },
            ]}
          />
          {d.dongKhongKhop.length ? (
            <Card size="small" title="Tiền vào không thuộc chứng từ">
              {d.dongKhongKhop.map((x, i) => (
                <div key={i}>
                  <DateText date={x.ngayGiaoDich} /> · <MoneyText value={x.soTien} /> · {x.noiDung} —{' '}
                  <em>{x.ghiChu}</em>
                </div>
              ))}
            </Card>
          ) : null}
        </>
      ) : null}
    </Flex>
  )
}

export function DoiSoatChuyenKhoanPage() {
  const { can } = usePermissions()
  const [tab, setTab] = useState('tai')
  return (
    <PageContainer
      title="Đối soát chuyển khoản"
      description={
        <span>
          Đối chiếu tiền chuyển khoản thực nhận trên sao kê ngân hàng với phiếu thu ở{' '}
          <Link to="/so-quy">Sổ quỹ</Link>.
        </span>
      }
    >
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          ...(can('SO_QUY_GHI')
            ? [
                {
                  key: 'tai',
                  label: 'Tải sao kê',
                  children: <TaiSaoKe onDone={() => setTab('tinh-trang')} />,
                },
              ]
            : []),
          { key: 'tinh-trang', label: 'Tình trạng', children: <TinhTrang /> },
        ]}
      />
    </PageContainer>
  )
}
