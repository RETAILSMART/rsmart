/** Sao lưu dữ liệu (§17) — trạng thái, "Sao lưu ngay", cảnh báo chuông khi lỗi / quá hạn / chưa chép ra ổ ngoài. */
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { apiGet, apiSend } from '../../api/client.ts'
import type { AiTongQuan, ItemResponse, SaoLuuTrangThai } from '../../api/types.ts'
import { resetDemoSession, setDemoVaiTro } from '../../auth/demoSession.ts'
import { type BackupService, setExtraDataSource } from '../../nghiep-vu/extraData.ts'
import { fixtureExtraSource } from '../../nghiep-vu/extraFixtures.ts'
import { renderApp } from '../../test/render.tsx'

afterEach(() => {
  resetDemoSession()
  setExtraDataSource(fixtureExtraSource)
  window.localStorage.clear()
})

function fakeBackup(over: Partial<SaoLuuTrangThai> = {}): BackupService & { runs: string[] } {
  const runs: string[] = []
  const st: SaoLuuTrangThai = {
    batTuDong: true,
    lich: '01:30',
    lanTiepTheo: '2026-11-13T18:30:00.000Z',
    dangChay: false,
    lanCuoi: {
      luc: '2026-11-12T18:30:00.000Z',
      thanhCong: true,
      file: 'rsmart_20261113T0130.rsmb',
      thongBao: 'Đã sao lưu rsmart_20261113T0130.rsmb và chép ra ngoài',
      chepRaNgoai: true,
      nguoiChay: 'HE_THONG',
    },
    banMoiNhatLuc: '2026-11-12T18:30:00.000Z',
    quaHan: false,
    thuMuc: '/may/backups',
    thuMucNgoai: '/Volumes/O_NGOAI/rsmart',
    thuMucNgoaiSanSang: true,
    maKhoa: 'a1b2c3d4',
    giu: { ngay: 14, chuNhat: 8 },
    danhSach: [
      {
        file: 'rsmart_20261113T0130.rsmb',
        taoLuc: '2026-11-12T18:30:00.000Z',
        kichThuoc: 2_097_152,
        daChepRaNgoai: true,
      },
    ],
    ...over,
  }
  return { runs, status: () => Promise.resolve(st), start: (by) => (runs.push(by), { batDau: true }) }
}

describe('Sao lưu dữ liệu', () => {
  it('bản demo: không có sao lưu', async () => {
    expect((await apiGet<ItemResponse<SaoLuuTrangThai | null>>('/sao-luu')).data).toBeNull()
    await expect(apiSend('POST', '/sao-luu', {})).rejects.toMatchObject({ code: 'SAO_LUU_KHONG_KHA_DUNG' })
    renderApp('/thiet-lap/sao-luu')
    expect(await screen.findByText(/Máy chủ chưa bật sao lưu/)).toBeInTheDocument()
  })

  it('máy chủ: trạng thái, danh sách, mã khóa, sao lưu ngay', async () => {
    const svc = fakeBackup()
    setExtraDataSource({ ...fixtureExtraSource, backup: svc })
    renderApp('/thiet-lap/sao-luu')
    expect(await screen.findByText('Mỗi đêm lúc 01:30 (giờ VN)')).toBeInTheDocument()
    expect(screen.getAllByText('a1b2c3d4').length).toBeGreaterThan(0)
    expect(screen.getByText('2 MB')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sao lưu ngay' }))
    expect(await screen.findByText('Đang sao lưu…')).toBeInTheDocument()
    expect(svc.runs).toHaveLength(1)
  })

  it('chuông: sao lưu lỗi và chưa chép ra ổ ngoài — chỉ chủ cửa hàng / người sửa cấu hình', async () => {
    setExtraDataSource({
      ...fixtureExtraSource,
      backup: fakeBackup({
        lanCuoi: {
          luc: '2026-11-12T18:30:00.000Z',
          thanhCong: false,
          file: null,
          thongBao: 'mongodump lỗi',
          chepRaNgoai: false,
          nguoiChay: 'HE_THONG',
        },
        thuMucNgoaiSanSang: false,
      }),
    })
    const t = (await apiGet<ItemResponse<AiTongQuan>>('/ai/tong-quan')).data
    expect(t.canhBaoVanHanh.map((a) => a.ma)).toEqual(['BACKUP_FAILED', 'BACKUP_COPY_MISSING'])
    setDemoVaiTro('THU_KHO')
    expect((await apiGet<ItemResponse<AiTongQuan>>('/ai/tong-quan')).data.canhBaoVanHanh).toEqual([])
  })
})
