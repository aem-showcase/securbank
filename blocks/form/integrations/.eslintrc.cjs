module.exports = {
  env: {
    browser: true,
    es2021: true,
  },
  rules: {
    'import/no-relative-packages': 'off',
    'no-use-before-define': ['error', { functions: false, classes: true, variables: false }],
    'import/prefer-default-export': 'off',
    'no-console': 'off',
  },
};
