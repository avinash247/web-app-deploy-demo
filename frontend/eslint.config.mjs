import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  {
    ignores: [".next/**", "out/**", "src/gen/**", "playwright-report/**", "test-results/**", "coverage/**"],
  },
  ...nextVitals,
  ...nextTs,
];

export default eslintConfig;
