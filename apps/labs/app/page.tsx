import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { getServerProductOrigin } from "@xenode/config";
import { Header, pageMetadata } from "./Shell";
import { product } from "./voice/product";
import s from "./portfolio.module.css";

export const metadata = pageMetadata(
  "Xenode Labs",
  "Explore the products we build at Xenode Labs.",
  "/",
);

function products() {
  return [
    {
      name: product.name,
      href: "/freefall",
      description:
        "Control your Windows PC with your voice, from opening apps to editing notes.",
      art: (
        <div className={s.voice}>
          <Image
            src="/voice.webp"
            alt=""
            width={1600}
            height={1600}
            unoptimized
            loading="eager"
          />
        </div>
      ),
    },
    {
      name: "Xenode Drive",
      href: getServerProductOrigin("drive"),
      description:
        "Store, organize and share files with end-to-end encryption.",
      art: (
        <div className={s.drive}>
          <div>
            <i />
            <i />
            <i />
          </div>
        </div>
      ),
    },
    {
      name: "Xenode Photos",
      href: getServerProductOrigin("photos"),
      description:
        "Keep your photos and videos together in a private, encrypted library.",
      art: (
        <div className={s.photos}>
          <div>
            {Array.from({ length: 8 }, (_, i) => (
              <i key={i} style={{ transform: "rotate(" + i * 45 + "deg)" }} />
            ))}
          </div>
        </div>
      ),
    },
  ];
}

export default function Home() {
  return (
    <>
      <Header />
      <main className={s.home}>
        <h1>
          Our <em>products</em>
        </h1>
        <div className={s.grid}>
          {products().map(({ name, href, description, art }) => {
            const Arrow = href.startsWith("/") ? ArrowRight : ArrowUpRight;
            return (
              <Link key={href} href={href} className={s.card}>
                <div aria-hidden="true" className={s.art}>
                  {art}
                </div>
                <h2>
                  {name} <Arrow strokeWidth={1.6} />
                </h2>
                <p>{description}</p>
              </Link>
            );
          })}
        </div>
      </main>
    </>
  );
}
