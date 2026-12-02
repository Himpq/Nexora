/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        gmail: {
          bg: "#F6F8FC",
          surface: "#FFFFFF",
          hover: "#F2F6FC",
          selected: "#C2DBFF",
          activeNav: "#D3E3FD",
          compose: "#C2E7FF",
          composeHover: "#B3DEFF",
          border: "#E1E5EA",
          text: "#1F1F1F",
          muted: "#5F6368",
          accent: "#0B57D0",
        },
      },
    },
  },
  plugins: [],
};