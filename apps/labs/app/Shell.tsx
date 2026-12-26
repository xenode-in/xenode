import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { getServerProductOrigin, validateWebOrigin } from "@xenode/config";
import { ThemeMenu } from "@xenode/ui/components/appearance";
import styles from "./shell.module.css";

export function pageMetadata(title: string, description: string, path: string) {
  const url = new URL(
    path,
    validateWebOrigin("https://labs.xenode.in", "Labs canonical URL"),
  ).href;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, type: "website", url },
  };
}

export function Header({ children }: { children?: React.ReactNode }) {
  return (
    <header id="top" className={styles.header}>
      <Link className={styles.brand} href="/">
        Xenode
      </Link>
      {children}
      <div className={styles.tools}>
        <ThemeMenu showAccent={!children} />
        {children ? (
          <Link className={styles.visit} href="/#products">
            <ArrowLeft size={16} />
            All products
          </Link>
        ) : (
          <a className={styles.visit} href={getServerProductOrigin("drive")}>
            Open Drive <ArrowUpRight size={16} />
          </a>
        )}
      </div>
    </header>
  );
}
