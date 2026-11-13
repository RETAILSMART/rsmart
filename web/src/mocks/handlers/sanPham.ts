import { type DefaultBodyType, HttpResponse, type PathParams, http } from 'msw'
import type { ApiErrorBody, ListResponse, SanPhamListItem } from '../../api/types.ts'
import { isPositiveDecimal } from '../../domain/decimal.ts'
import { matchesQuery } from '../../domain/text.ts'
import { collection } from '../db.ts'
import type { LoHangRecord } from '../records.ts'
import { apiPath, errorResponse, parseListParams, simulateLatency } from './http.ts'

export const sanPhamHandlers = [
  http.get<PathParams, DefaultBodyType, ListResponse<SanPhamListItem> | ApiErrorBody>(
    apiPath('/san-pham'),
    async ({ request }) => {
      await simulateLatency()
      const url = new URL(request.url)
      const params = parseListParams(url.searchParams)
      if ('error' in params) return errorResponse(400, 'THAM_SO_KHONG_HOP_LE', params.error)
      const q = (url.searchParams.get('q') ?? '').trim()

      const [sanPham, danhMuc, thuongHieu, donViTinh, tonKho, loHang] = await Promise.all([
        collection('San_pham'),
        collection('Danh_muc'),
        collection('Thuong_hieu'),
        collection('Don_vi_tinh'),
        collection('Ton_kho'),
        collection('Lo_hang'),
      ])
      const dmBy = new Map(danhMuc.map((d) => [d.maDanhMuc, d]))
      const thBy = new Map(thuongHieu.map((t) => [t.maThuongHieu, t]))
      const dvBy = new Map(donViTinh.map((d) => [d.maDonVi, d]))
      const tonBy = new Map(tonKho.map((t) => [t.maSKU, t.soLuongTon]))
      const lotsBy = new Map<string, LoHangRecord[]>()
      for (const lot of loHang) {
        const list = lotsBy.get(lot.maSKU) ?? []
        list.push(lot)
        lotsBy.set(lot.maSKU, list)
      }

      const filtered = sanPham
        .filter(
          (sp) =>
            !q ||
            matchesQuery(
              [
                sp.tenSanPham,
                sp.maSKU,
                sp.maVach,
                ...sp.maSKUCu,
                ...sp.maVachPhu,
                ...sp.donViQuyDoi.map((d) => d.maVach),
              ].join(' '),
              q,
            ),
        )
        .sort((a, b) => a.maSKU.localeCompare(b.maSKU))

      const page = filtered.slice(params.currentItem, params.currentItem + params.pageSize)
      const data: SanPhamListItem[] = page.map((sp) => {
        const { giaVonThamKhao: _hiddenCost, donViQuyDoi, ...rest } = sp
        void _hiddenCost
        const dm = dmBy.get(sp.maDanhMuc)
        const dv = dvBy.get(sp.maDonVi)
        const hsdList = (lotsBy.get(sp.maSKU) ?? [])
          .filter((l) => l.hanSuDung !== null && isPositiveDecimal(l.soLuongTon))
          .map((l) => l.hanSuDung as string)
          .sort()
        return {
          ...rest,
          tenDanhMuc: dm?.tenDanhMuc ?? sp.maDanhMuc,
          tenDanhMucCha: dm?.maDanhMucCha ? (dmBy.get(dm.maDanhMucCha)?.tenDanhMuc ?? null) : null,
          tenThuongHieu: sp.maThuongHieu ? (thBy.get(sp.maThuongHieu)?.tenThuongHieu ?? null) : null,
          donVi: {
            maDonVi: sp.maDonVi,
            tenDonVi: dv?.tenDonVi ?? sp.maDonVi,
            choPhepSoLe: dv?.choPhepSoLe ?? false,
            soChuSoThapPhan: dv?.soChuSoThapPhan ?? 0,
          },
          donViQuyDoi: donViQuyDoi.map((d) => ({
            ...d,
            tenDonVi: dvBy.get(d.maDonVi)?.tenDonVi ?? d.maDonVi,
          })),
          soLuongTon: tonBy.get(sp.maSKU) ?? '0',
          hsdSomNhat: hsdList[0] ?? null,
        }
      })

      return HttpResponse.json<ListResponse<SanPhamListItem>>({
        data,
        meta: { total: filtered.length, pageSize: params.pageSize, currentItem: params.currentItem },
      })
    },
  ),
]
