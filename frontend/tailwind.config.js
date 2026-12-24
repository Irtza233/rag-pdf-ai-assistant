/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Plus Jakarta Sans"', "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      colors: {
        bg: "rgb(var(--bg-rgb) / <alpha-value>)",
        surface: "rgb(var(--surface-rgb) / <alpha-value>)",
        elevated: "rgb(var(--elevated-rgb) / <alpha-value>)",
        ink: "rgb(var(--text-rgb) / <alpha-value>)",
        muted: "rgb(var(--muted-rgb) / <alpha-value>)",
        accent: {
          yellow: "rgb(var(--yellow-rgb) / <alpha-value>)",
          green: "rgb(var(--green-rgb) / <alpha-value>)",
          cyan: "rgb(var(--cyan-rgb) / <alpha-value>)",
          violet: "rgb(var(--violet-rgb) / <alpha-value>)",
          pink: "rgb(var(--pink-rgb) / <alpha-value>)",
        },
      },
      borderRadius: {
        control: "12px",
        card: "20px",
      },
      boxShadow: {
        "glow-yellow": "0 8px 28px -6px rgba(255, 210, 63, 0.28)",
        "glow-green": "0 8px 28px -6px rgba(46, 229, 157, 0.25)",
        "glow-cyan": "0 8px 28px -6px rgba(34, 211, 238, 0.28)",
        "glow-violet": "0 8px 28px -6px rgba(167, 139, 250, 0.25)",
        "glow-pink": "0 8px 28px -6px rgba(255, 92, 138, 0.25)",
      },
      animation: {
        "spin-slow": "spin 9s linear infinite",
        "shimmer-x": "shimmerX 2s linear infinite",
      },
      keyframes: {
        shimmerX: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
    },
  },
  plugins: [],
};
