import localFont from "next/font/local";
import { Libre_Baskerville } from "next/font/google";
import { ThemeProvider } from "@xenode/ui/theme-provider";
import "./globals.css";
import styles from "./shell.module.css";

const suisse = localFont({
  src: "../public/fonts/SuisseIntl-Regular.ttf",
  variable: "--font-suisse",
  display: "swap",
});
const brand = Libre_Baskerville({
  weight: "400",
  style: "italic",
  subsets: ["latin"],
  variable: "--font-brand",
  display: "swap",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${suisse.variable} ${brand.variable}`}
    >
      <body className="font-sans antialiased">
        <ThemeProvider>
          {children}
          <footer className={styles.footer}>
            © {new Date().getUTCFullYear()} Xenode Labs
            <a href="#top">Back to top ↑</a>
          </footer>
        </ThemeProvider>
      </body>
    </html>
  );
}
