import js from '@eslint/js';
import parser from '@typescript-eslint/parser';

export default [{
  files: ['**/*.ts'],
  ignores: ['dist/**', 'node_modules/**'],
  languageOptions: { parser, ecmaVersion: 'latest', sourceType: 'module' },
  rules: {
    ...js.configs.recommended.rules,
    // Product contracts explicitly reject ASCII control characters in user input.
    'no-control-regex': 'off',
    // TypeScript resolves names, overloads, declarations, and constructor parameter properties.
    'no-undef': 'off',
    'no-redeclare': 'off',
    'no-dupe-class-members': 'off',
    'no-unused-vars': 'off',
  },
}];
