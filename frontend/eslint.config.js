import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores([
    'dist',
    'dist-may-chu',
    'dist-e2e-may-chu',
    'coverage',
    'src/nghiep-vu/fixtures',
    'public/mockServiceWorker.js',
    'playwright-report',
    'test-results',
    'screenshots',
  ]),
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: { ecmaVersion: 2023, globals: globals.browser },
  },
  {
    files: [
      'scripts/**/*.ts',
      'e2e/**/*.ts',
      'e2e-backend/**/*.ts',
      'e2e-trien-khai/**/*.ts',
      '*.config.{ts,js}',
    ],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2023, globals: globals.node },
  },
])
