import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'public', 'vendor/quiet-fx'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    // vendor/openpack 为上游 JS 移植（文件头 @ts-nocheck），不做 TS 注释风格约束。
    files: ['src/vendor/**'],
    rules: {
      '@typescript-eslint/ban-ts-comment': 'off',
    },
  },
);
