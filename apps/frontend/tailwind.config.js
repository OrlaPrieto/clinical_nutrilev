/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    "./src/**/*.{html,ts}",
  ],
  safelist: [
    'from-orange-500',
    'to-amber-600',
    'border-orange-400/20',
    'shadow-orange-500/5',
    'from-yellow-400',
    'to-orange-500',
    'border-yellow-400/20',
    'shadow-yellow-500/5',
    'from-sky-400',
    'to-indigo-600',
    'border-sky-400/20',
    'shadow-sky-500/5',
    'bg-gradient-to-br',
    'text-white'
  ],
  theme: {
    extend: {
      colors: {
        'nutri-rose': {
          DEFAULT: 'rgb(var(--nutri-rose-rgb) / <alpha-value>)',
          light: 'rgb(var(--nutri-rose-light-rgb) / <alpha-value>)',
          soft: 'rgb(var(--nutri-rose-soft-rgb) / <alpha-value>)',
          extra: 'rgb(var(--nutri-rose-extra-rgb) / <alpha-value>)',
          solid: 'rgb(var(--nutri-accent-solid-rgb) / <alpha-value>)',
        },
        'nutri-bg': 'rgb(var(--nutri-bg-rgb) / <alpha-value>)',
        'nutri-text': 'rgb(var(--nutri-text-rgb) / <alpha-value>)',
        'nutri-muted': 'rgb(var(--nutri-muted-rgb) / <alpha-value>)',
        'nutri-surface': 'rgb(var(--nutri-surface-rgb) / <alpha-value>)',
        'nutri-surface-elevated': 'rgb(var(--nutri-surface-elevated-rgb) / <alpha-value>)',
        'nutri-border': 'rgb(var(--nutri-border-rgb) / <alpha-value>)',
      },
      fontFamily: {
        'serif': ['Inter', 'sans-serif'],
        'sans': ['Inter', 'sans-serif'],
      },
      boxShadow: {
        'nutri': '0 10px 30px -5px rgb(var(--nutri-rose-rgb) / 0.1), 0 4px 6px -2px rgb(var(--nutri-rose-rgb) / 0.05)',
        'pink-soft': '0 4px 14px 0 rgb(var(--nutri-rose-rgb) / 0.12)',
        'card-mobile': '0 2px 12px -2px rgb(15 23 42 / 0.05), 0 1px 3px 0 rgb(15 23 42 / 0.03)',
        'sheet': '0 -12px 40px -8px rgb(0 0 0 / 0.22)',
      },
      borderRadius: {
        '4xl': '2rem',
        '5xl': '3rem',
      }
    },
  },
  plugins: [],
}
