/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { 950: "#050b1c", 900: "#081229", 800: "#0d1b3a", 700: "#14264d", 600: "#1d3563" },
        sig: { DEFAULT: "#22d3ee", deep: "#0ea5e9", amber: "#fbbf24", road: "#f59e0b" }
      },
      fontFamily: {
        sans: ["Outfit", "Noto Sans Devanagari", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"]
      }
    }
  },
  plugins: []
};
