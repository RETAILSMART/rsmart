/** Nguồn dữ liệu ngoài collection cho bản demo / Vitest: file trong src/nghiep-vu/fixtures (sinh bởi `npm run fixtures`). */
import {
  AI_FILES,
  type Ai01History,
  type AiModule,
  type ExtraDataSource,
  type RawEnvelope,
  type SalesHistory,
} from './extraData.ts'

const aiLoaders = import.meta.glob<unknown>('./fixtures/ai/*.json', { import: 'default' })
const extraLoaders = import.meta.glob<unknown>('./fixtures/extra/*.json', { import: 'default' })

const cache = new Map<string, Promise<unknown>>()
function load<T>(loaders: Record<string, () => Promise<unknown>>, key: string): Promise<T | null> {
  let p = cache.get(key)
  if (!p) {
    const loader = loaders[key]
    p = loader ? loader() : Promise.resolve(null)
    cache.set(key, p)
  }
  return p as Promise<T | null>
}

export const fixtureExtraSource: ExtraDataSource = {
  envelope: (m: AiModule) => load<RawEnvelope>(aiLoaders, `./fixtures/ai/${AI_FILES[m]}`),
  salesHistory: () => load<SalesHistory>(extraLoaders, './fixtures/extra/Lich_su_ban_mo_phong.json'),
  ai01History: () => load<Ai01History>(extraLoaders, './fixtures/extra/Lich_su_ban_ai01.json'),
}
