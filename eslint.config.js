/**
 * ESLint: finds bugs and enforces the architecture rules (Stage 3, section 4.1).
 * Formatting is NOT checked here; Prettier does that (see .prettierrc.json).
 */
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  // Generated or built files are never linted.
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      'apps/backend/src/generated/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // A variable starting with _ is deliberately unused.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Always use === so "0" and 0 are never confused.
      eqeqeq: ['error', 'always'],
      // Leftover debugging output. Use the logger (src/config/logger.ts) instead.
      'no-console': 'error',
      // `var` has confusing scoping; const/let only.
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },

  // -------------------------------------------------------------------------
  // Layering rules (ADR-01, ADR-05). Each layer may only call the one below.
  // -------------------------------------------------------------------------

  // Routes and controllers talk to services, never to the database directly.
  {
    files: ['apps/backend/src/**/*.routes.ts', 'apps/backend/src/**/*.controller.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/config/prisma*', '**/generated/prisma*', '@prisma/client'],
              message:
                'Routes and controllers must not use the database. Call a service function instead (docs/stage-03-architecture.md section 4.1).',
            },
          ],
        },
      ],
    },
  },

  // Services contain business rules and know nothing about HTTP.
  {
    files: ['apps/backend/src/**/*.service.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'express',
              message: 'Services must not know about HTTP. Pass plain values in and out.',
            },
          ],
        },
      ],
    },
  },

  // The web app runs in a browser and follows the rules of React hooks.
  {
    files: ['apps/admin-web/{src,tests}/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    languageOptions: { globals: globals.browser },
  },

  // Scripts and tests may print.
  {
    files: [
      'apps/backend/prisma/**/*.ts',
      'apps/backend/scripts/**/*.ts',
      'apps/backend/tests/**/*.ts',
      '*.config.{js,ts}',
    ],
    rules: { 'no-console': 'off' },
  },

  // Must be last: turns off any ESLint rule that would fight with Prettier.
  prettier,
);
