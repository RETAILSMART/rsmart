import { describe, expect, it } from 'vitest'
import { fromEjson } from './ejson.ts'

describe('fromEjson', () => {
  it('chuyển các kiểu Extended JSON theo hợp đồng API', () => {
    expect(
      fromEjson({
        _id: { $oid: '1646a211f27d931f46837b19' },
        ngayTao: { $date: '2026-11-11T17:00:00.000Z' },
        soLuongTon: { $numberDecimal: '49' },
        lon: { $numberLong: '42' },
        giaBan: 22000,
        con: [{ heSoQuyDoi: { $numberDecimal: '24' } }],
        rong: null,
      }),
    ).toEqual({
      _id: '1646a211f27d931f46837b19',
      ngayTao: '2026-11-11T17:00:00.000Z',
      soLuongTon: '49',
      lon: 42,
      giaBan: 22000,
      con: [{ heSoQuyDoi: '24' }],
      rong: null,
    })
  })
  it('báo lỗi rõ ràng thay vì âm thầm bỏ qua', () => {
    expect(() => fromEjson({ x: { $regex: 'a' } })).toThrow(/chưa hỗ trợ \$regex/)
    expect(() => fromEjson({ $set: 1, y: 2 })).toThrow(/khóa không hợp lệ/)
    expect(() => fromEjson({ d: { $date: '12/11/2026' } })).toThrow(/ISO UTC/)
    expect(() => fromEjson({ n: { $numberLong: '9007199254740993' } })).toThrow(/an toàn/)
    expect(() => fromEjson({ q: { $numberDecimal: '1,5' } })).toThrow()
    expect(() => fromEjson(Number.NaN)).toThrow()
  })
})
