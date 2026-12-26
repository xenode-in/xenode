import { getServerProductOrigin, validateWebOrigin } from "@xenode/config";
import { ArrowUpRight } from "lucide-react";
import { product } from "./voice/product";
import Showcase from "./voice/Showcase";
import styles from "./shell.module.css";

const origin = validateWebOrigin(
  "https://labs.xenode.in",
  "Labs canonical URL",
);
const title = product.name + " — Xenode Labs";
const description = product.description;

export const metadata = {
  title,
  description,
  alternates: { canonical: origin },
  openGraph: { title, description, type: "website", url: origin },
};

export default function Home() {
  return (
    <>
      <header className={styles.header} id="top">
        <a className={styles.brand} href="#top">
          Xenode <em>Labs</em>
        </a>
        <nav aria-label={product.name}>
          <a href="#overview">Overview</a>
          <a href="#demos">Demos</a>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <a className={styles.visit} href={getServerProductOrigin("drive")}>
          Visit Xenode <ArrowUpRight size={16} />
        </a>
      </header>
      <Showcase />
      <footer className={styles.footer}>
        © {new Date().getUTCFullYear()} Xenode Labs
        <a href="#top">Back to top ↑</a>
      </footer>
    </>
  );
}
