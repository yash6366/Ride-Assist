/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#eef3ff',
          100: '#dce6ff',
          200: '#b9ceff',
          300: '#88acff',
          400: '#5381ff',
          500: '#2563eb',
          600: '#1d4ed8',
          700: '#16388f',
          800: '#0f255c',
          900: '#0a193d',
          950: '#060f26',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(10, 25, 61, 0.06), 0 4px 14px rgba(10, 25, 61, 0.04)',
      },
    },
  },
  plugins: [],
};
