import localFont from "next/font/local";
import "./globals.css";

const suisse = localFont({
  src: "../public/fonts/SuisseIntl-Regular.ttf",
  display: "swap",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={suisse.className}>{children}</body>
    </html>
  );
}
