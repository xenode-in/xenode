import type { Metadata } from "next";
import localFont from "next/font/local";
import { Libre_Baskerville } from "next/font/google";
import { validateWebOrigin } from "@xenode/config";
import { ThemeProvider } from "@xenode/ui/theme-provider";
import "./globals.css";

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

const origin = validateWebOrigin(
  "https://labs.xenode.in",
  "Labs canonical URL",
);
const title = "Xenode Labs";
const description =
  "Experiments, product updates, and engineering notes from the team building Xenode.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: origin },
  openGraph: { title, description, type: "website", url: origin },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${suisse.variable} ${brand.variable}`}
    >
      <body className="font-sans antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
