import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const literalColor = '/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\\b|\\b(?:rgba?|hsla?)\\s*\\(/i'
const literalColorMessage = 'Usa un token de src/theme/tokens.css en lugar de un color literal.'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=${literalColor}]`, message: literalColorMessage },
        { selector: `TemplateElement[value.raw=${literalColor}]`, message: literalColorMessage },
        { selector: `JSXText[value=${literalColor}]`, message: literalColorMessage },
      ],
    },
  },
])
