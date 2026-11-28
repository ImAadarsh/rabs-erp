import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';

const brand = (step: number) => `rgb(var(--zaam-${step}) / <alpha-value>)`;
const brandScale = {
  50: brand(50),
  100: brand(100),
  200: brand(200),
  300: brand(300),
  400: brand(400),
  500: brand(500),
  600: brand(600),
  700: brand(700),
  800: brand(800),
  900: brand(900),
  950: brand(950)
};

const config: Config = {
  darkMode: ['class'],
  content: ['./src/app/**/*.{ts,tsx}', './src/components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // RABS Crimson primary ramp + Gold accent, resolved via Zaam CSS variables so dark mode lifts cleanly.
        brand: {
          DEFAULT: brand(500),
          ...brandScale,
          charcoal: 'rgb(var(--brand-charcoal) / <alpha-value>)'
        },
        zaam: {
          ...brandScale,
          gold: brand(500),
          black: '#0B0D12',
          white: '#FFFFFF',
          charcoal: '#1A1D24',
          grey: '#646B78',
          soft: '#E3E6EB'
        },
        canvas: 'hsl(var(--canvas))',
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))'
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))'
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))'
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))'
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
          gold: 'rgb(var(--gold-500) / <alpha-value>)',
          orange: 'rgb(var(--gold-400) / <alpha-value>)'
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))'
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))'
        }
      },
      backgroundImage: {
        'gold-radial': 'radial-gradient(closest-side, #D4AF37, rgba(212,175,55,0))',
        'gold-linear': 'linear-gradient(135deg, #D4AF37 0%, #E8A33D 100%)',
        'glass-gradient': 'linear-gradient(145deg, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0.01) 100%)'
      },
      borderRadius: {
        card: '14px',
        xl: '0.75rem',
        '2xl': '1rem',
        '3xl': '1.375rem'
      },
      boxShadow: {
        xs: '0 1px 2px rgba(16, 24, 40, 0.05)',
        card: '0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.03)',
        'elev-1': '0 1px 2px rgba(16, 24, 40, 0.05)',
        'elev-2': '0 4px 12px -2px rgba(16, 24, 40, 0.08), 0 2px 4px -2px rgba(16, 24, 40, 0.04)',
        'elev-3': '0 16px 40px -8px rgba(16, 24, 40, 0.18), 0 4px 12px -4px rgba(16, 24, 40, 0.06)',
        glow: '0 0 0 4px rgb(var(--zaam-500) / 0.14)'
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        heading: ['var(--font-display)', 'var(--font-sans)', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'sans-serif']
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(.22,.61,.36,1)'
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' }
        },
        'scale-in': {
          '0%': { opacity: '0', transform: 'scale(0.97)' },
          '100%': { opacity: '1', transform: 'scale(1)' }
        },
        'slide-in-right': {
          '0%': { transform: 'translateX(100%)' },
          '100%': { transform: 'translateX(0)' }
        },
        'slide-in-left': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(0)' }
        }
      },
      animation: {
        'fade-in': 'fade-in 320ms var(--ease, cubic-bezier(.22,.61,.36,1)) both',
        'scale-in': 'scale-in 180ms var(--ease, cubic-bezier(.22,.61,.36,1)) both',
        'slide-in': 'slide-in-right 260ms var(--ease, cubic-bezier(.22,.61,.36,1)) both',
        'slide-in-left': 'slide-in-left 240ms var(--ease, cubic-bezier(.22,.61,.36,1)) both'
      }
    }
  },
  plugins: [
    // `rail:` styles apply only to the desktop sidebar while it is collapsed to the icon rail.
    plugin(({ addVariant }) => {
      addVariant('rail', '[data-sidebar=collapsed] .sb-desktop &');
      addVariant('expanded', 'html:not([data-sidebar=collapsed]) .sb-desktop &');
    })
  ]
};
export default config;
