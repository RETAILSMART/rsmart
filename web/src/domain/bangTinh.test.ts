import { describe, expect, it } from 'vitest'
import { crc32, excelSerialToDate, parseCsv, readXlsx, unzip, xlsxFromRows } from './bangTinh.ts'
import { dateColumns, mapHeader, parseTien, rowsFromTable } from './tonDauKyFile.ts'

const enc = new TextEncoder()

/** Zip nén deflate (như Excel lưu) — để kiểm đường giải nén. */
async function zipDeflated(files: Array<{ name: string; data: Uint8Array }>): Promise<ArrayBuffer> {
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const comp = new Uint8Array(
      await new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(f.data)
            c.close()
          },
        }).pipeThrough(
          new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>,
        ),
      ).arrayBuffer(),
    )
    const name = enc.encode(f.name)
    const l = new DataView(new ArrayBuffer(30))
    l.setUint32(0, 0x04034b50, true)
    l.setUint16(8, 8, true)
    l.setUint32(14, crc32(f.data), true)
    l.setUint32(18, comp.length, true)
    l.setUint32(22, f.data.length, true)
    l.setUint16(26, name.length, true)
    parts.push(new Uint8Array(l.buffer), name, comp)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(10, 8, true)
    c.setUint32(16, crc32(f.data), true)
    c.setUint32(20, comp.length, true)
    c.setUint32(24, f.data.length, true)
    c.setUint16(28, name.length, true)
    c.setUint32(42, offset, true)
    central.push(new Uint8Array(c.buffer), name)
    offset += 30 + name.length + comp.length
  }
  const size = central.reduce((s, p) => s + p.length, 0)
  const e = new DataView(new ArrayBuffer(22))
  e.setUint32(0, 0x06054b50, true)
  e.setUint16(8, files.length, true)
  e.setUint16(10, files.length, true)
  e.setUint32(12, size, true)
  e.setUint32(16, offset, true)
  const all = [...parts, ...central, new Uint8Array(e.buffer)]
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0))
  let k = 0
  for (const p of all) {
    out.set(p, k)
    k += p.length
  }
  return out.buffer
}

describe('bảng tính', () => {
  it('xlsx mẫu → đọc lại đúng (tiếng Việt, số, ô trống)', async () => {
    const bytes = xlsxFromRows([
      ['Mã hàng', 'Tên hàng', 'Số lượng'],
      ['SP000001', 'Bánh "La" & kem <dừa>', 12],
      ['SP000002', null, 3.5],
    ])
    const rows = await readXlsx(bytes.slice().buffer)
    expect(rows).toEqual([
      ['Mã hàng', 'Tên hàng', 'Số lượng'],
      ['SP000001', 'Bánh "La" & kem <dừa>', '12'],
      ['SP000002', '', '3.5'],
    ])
  })

  it('xlsx nén deflate + chuỗi dùng chung + ngày kiểu số của Excel', async () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>46370</v></c></row></sheetData></worksheet>'
    const shared =
      '<sst><si><t>Mã hàng</t></si><si><r><t>Hạn sử </t></r><r><t>dụng</t></r></si><si><t>SP000001</t></si></sst>'
    const buf = await zipDeflated([
      { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheet) },
      { name: 'xl/sharedStrings.xml', data: enc.encode(shared) },
    ])
    expect((await unzip(buf)).size).toBe(2)
    const rows = await readXlsx(buf, dateColumns)
    expect(rows[1]).toEqual(['SP000001', excelSerialToDate(46370)])
    expect(excelSerialToDate(46370)).toBe('2026-12-14')
  })

  it('CSV: BOM, chấm phẩy, ngoặc kép, dòng trống', () => {
    expect(parseCsv('﻿Mã hàng;Số lượng\r\nSP000001;"1,5"\r\n\r\n"SP;2";"a ""b"""\n')).toEqual([
      ['Mã hàng', 'Số lượng'],
      ['SP000001', '1,5'],
      ['SP;2', 'a "b"'],
    ])
  })
})

describe('file tồn đầu kỳ', () => {
  it('nhận cột theo tiêu đề không dấu; bỏ dòng số lượng trống / 0; đổi tên đơn vị sang mã; tiền có dấu chấm', () => {
    expect(
      mapHeader(['Mã hàng', 'Tên hàng', 'ĐƠN VỊ', 'Số lượng', 'Hạn sử dụng (dd/mm/yyyy)', 'Giá vốn (VND)']),
    ).toEqual({
      maHang: 0,
      maDonVi: 2,
      soLuong: 3,
      hanSuDung: 4,
      giaVon: 5,
    })
    const r = rowsFromTable(
      [
        ['Mã hàng', 'Đơn vị', 'Số lượng', 'Hạn sử dụng', 'Giá vốn'],
        ['SP000001', 'Gói', '12', '14/12/2026', '15.000'],
        ['SP000002', '', '', '', ''],
        ['SP000003', 'THUNG', '0', '', ''],
        ['SP000232', '', '1,25', '', ''],
      ],
      new Map([['goi', 'GOI']]),
    )
    expect(r.boQua).toBe(2)
    expect(r.dong).toEqual([
      {
        maHang: 'SP000001',
        maDonVi: 'GOI',
        soLuong: '12',
        hanSuDung: '14/12/2026',
        ngaySanXuat: null,
        giaVon: 15000,
      },
      {
        maHang: 'SP000232',
        maDonVi: null,
        soLuong: '1.25',
        hanSuDung: null,
        ngaySanXuat: null,
        giaVon: null,
      },
    ])
    expect(rowsFromTable([['Tên', 'SL']], new Map()).loi).toContain('Mã hàng')
    expect(parseTien('45,000 ₫')).toBe(45000)
    expect(parseTien('12a')).toBeNaN()
  })
})
