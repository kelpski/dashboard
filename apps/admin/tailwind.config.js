/** Brand: Ivory #F7F5EF · Deep Teal #123F3C · Mint #91C9BC · Sand #D7C5AC · Charcoal #151B1C */
const v = (n) => `rgb(var(--${n}) / <alpha-value>)`;
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: '#F7F5EF', teal: { DEFAULT: '#123F3C', 700: '#0E3330', 600: '#1A5551', 500: '#2A6B66' }, mint: '#91C9BC', sand: '#D7C5AC', charcoal: '#151B1C',
        bg: v('bg'), surface: v('surface'), raised: v('raised'), line: v('line'), ink: v('ink'), muted: v('muted'), faint: v('faint'),
        accent: v('accent'), 'accent-ink': v('accent-ink'), soft: v('soft'),
        ok: v('ok'), warn: v('warn'), bad: v('bad'), info: v('info'),
      },
      fontFamily: {
        sans: ['"Manrope Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Fraunces Variable"', 'ui-serif', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: { xl: '14px', '2xl': '18px' },
      boxShadow: { card: '0 1px 0 rgb(var(--line) / 0.6), 0 1px 2px rgb(0 0 0 / 0.04)', pop: '0 12px 40px -12px rgb(0 0 0 / 0.25)' },
      keyframes: { in: { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } }, slide: { from: { transform: 'translateX(24px)', opacity: 0 }, to: { transform: 'none', opacity: 1 } } },
      animation: { in: 'in .25s ease-out both', slide: 'slide .25s ease-out both' },
    },
  },
};
