/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        app: '#0B0B0F',
        panel: '#141419',
        card: '#1F1F27',
        line: '#2A2A35',
        accent: { DEFAULT: '#00D2FF', mint: '#00E5C3' },
        playhead: '#FF4D6A',
      },
      fontFamily: {
        sans: ['Inter Variable', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
