import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        H5P: 'writable',
        H5PIntegration: 'writable',
        H5PEditor: 'writable'
      }
    },
    rules: {
      'no-var': 'error',
      'no-unused-vars': 'error',
      'no-trailing-spaces': 'error',
      'semi': [2, 'always'],
      'indent': ['error', 2, { SwitchCase: 1 }],
      'brace-style': ['error', 'stroustrup'],
      'keyword-spacing': ['error', { after: true }],
      'comma-spacing': ['error', { before: false, after: true }],
      'space-infix-ops': ['error', { int32Hint: false }],
      'eqeqeq': [2, 'smart'],
      'space-before-blocks': 'error',
      'space-before-function-paren': ['error', {
        anonymous: 'always',
        named: 'never',
        asyncArrow: 'always'
      }],
      'no-extra-boolean-cast': 'off',
      'no-console': ['error', { allow: ['warn', 'error'] }]
    }
  }
];
