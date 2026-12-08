import tseslint from 'typescript-eslint';

export default tseslint.config(
  ...tseslint.configs.recommended,
  {
    files: ['client/src/**/*.ts', 'client/src/**/*.tsx', 'shared/**/*.ts', 'worker/**/*.ts', 'tests/unit/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
);
