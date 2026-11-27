import type { Config } from 'tailwindcss';

const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
                // NEXUS brand kit constants
        navy: '#0B1220',
        violet: '#8B5CF6',
        cyan: '#22D3EE',
        // Theme tokens (light/dark + role aware, see src/index.css)
        bg: v('bg'),
        surface: v('surface'),
        'surface-2': v('surface-2'),
        line: v('line'),
        fg: v('fg'),
        muted: v('muted'),
        header: v('header'),
        accent: { DEFAULT: v('accent'), fg: v('accent-fg') },
        danger: { DEFAULT: '#C62828', fg: v('danger-fg') },
        warning: { DEFAULT: '#B9770A', fg: v('warning-fg') },
        ok: { DEFAULT: '#1D7A52', fg: v('ok-fg') },
      },
      fontFamily: {
        display: ['Orbitron', '"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
        sans: ['"IBM Plex Sans Arabic"', 'system-ui', '-apple-system', 'Segoe UI', 'Tahoma', 'sans-serif'],
      },
      boxShadow: { card: '0 1px 2px rgb(11 18 32 / 0.06), 0 4px 16px rgb(11 18 32 / 0.06)' },
    },
  },
  plugins: [],
} satisfies Config;
