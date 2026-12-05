/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--c-bg) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        surface2: "rgb(var(--c-surface2) / <alpha-value>)",
        surface3: "rgb(var(--c-surface3) / <alpha-value>)",
        border: "rgb(var(--c-border) / <alpha-value>)",
        muted: "rgb(var(--c-muted) / <alpha-value>)",
        // Brand blue. `accent` reads well as text on dark/light surfaces, `accent-dark`
        // is the fill for solid buttons (white text passes contrast on it).
        accent: "rgb(var(--c-accent) / <alpha-value>)",
        "accent-dark": "#2563EB",
        "accent-deep": "#1D4ED8",
        "accent-light": "rgb(var(--c-accent-light) / <alpha-value>)",
        // Green is reserved for good news: success messages, money, healthy metrics.
        success: "#25A865",
        "success-light": "rgb(var(--c-success-light) / <alpha-value>)",
      },
      fontFamily: {
        display: ["Inter", "sans-serif"],
        mono: ["DM Mono", "monospace"],
      },
      boxShadow: {
        card: "var(--shadow-card)",
        "card-hover": "var(--shadow-card-hover)",
        glow: "0 0 0 1px rgba(59,130,246,0.3), 0 0 20px rgba(59,130,246,0.1)",
      },
      backgroundImage: {
        "gradient-card": "var(--gradient-card)",
        "gradient-accent": "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)",
      },
    },
  },
  plugins: [],
};
