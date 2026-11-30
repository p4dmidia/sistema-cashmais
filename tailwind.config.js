/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/react-app/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        organo: {
          forest: '#1F361D',
          'forest-dark': '#152614',
          leaf: '#6F8241',
          gold: '#8C8356',
          'gold-hover': '#787046',
          ink: '#1A1A1A',
          muted: '#767676',
          line: '#E5E5E5',
          surface: '#FAF9F6',
          whatsapp: '#25D366',
        },
      },
      fontFamily: {
        sans: ['Montserrat', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['Lora', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
