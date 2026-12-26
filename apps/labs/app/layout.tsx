import localFont from "next/font/local";
import "./globals.css";
import styles from "./shell.module.css";

const suisse = localFont({
  src: "../public/fonts/SuisseIntl-Regular.ttf",
  display: "swap",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={suisse.className}>
        {children}
        <footer className={styles.footer}>
          © {new Date().getUTCFullYear()} Xenode Labs
          <a href="#top">Back to top ↑</a>
        </footer>
      </body>
    </html>
  );
}
