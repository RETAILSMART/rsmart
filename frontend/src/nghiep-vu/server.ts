import { setupServer } from 'msw/node'
import { handlers } from './handlers/index.ts'

/** API giả lập cho môi trường test (Node). */
export const server = setupServer(...handlers)
