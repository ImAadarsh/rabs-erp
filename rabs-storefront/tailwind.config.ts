import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#faf9f7',
        ink: '#1a1816',
        brand: {
          50: '#fdf3f3',
          100: '#fbe5e5',
          200: '#f6cdcd',
          300: '#efa8a8',
          400: '#e57878',
          500: '#d64b4b',
          600: '#a31f24',
          700: '#8a1a1f',
          800: '#71171b',
          900: '#5c1518'
        },
        gold: '#d4af37'
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        serif: ['var(--font-fraunces)', 'Georgia', 'serif']
      },
      maxWidth: {
        '8xl': '1400px'
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' }
        },
        marquee: {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(-50%)' }
        }
      },
      animation: {
        'fade-in': 'fade-in 0.5s ease-out both',
        marquee: 'marquee 30s linear infinite'
      }
    }
  },
  plugins: []
};

export default config;
