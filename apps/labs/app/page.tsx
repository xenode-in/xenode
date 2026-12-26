import Link from "next/link";
import Image from "next/image";
import { Artwork } from "./Artwork";
import hero from "./aurora.module.css";
import { ArrowDown, ArrowUpRight, ArrowRight } from "lucide-react";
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
      href: product.path,
      description: product.summary,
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
      <div className={hero.hero}>
        <Header />
        <div className={hero.intro}>
          <h1>
            Xenode <em>Labs</em>
          </h1>
          <p>Voice control and private storage for your files and photos.</p>
          <a href="#products">
            Explore products <ArrowDown size={17} />
          </a>
        </div>
        <Artwork />
      </div>
      <main id="products" className={s.home}>
        <h2>
          Our <em>products</em>
        </h2>
        <div className={s.grid}>
          {products().map(({ name, href, description, art }) => {
            const Arrow = href.startsWith("/") ? ArrowRight : ArrowUpRight;
            return (
              <Link key={href} href={href} className={s.card}>
                <div aria-hidden="true" className={s.art}>
                  {art}
                </div>
                <h3>
                  {name} <Arrow strokeWidth={1.6} />
                </h3>
                <p>{description}</p>
              </Link>
            );
          })}
        </div>
      </main>
    </>
  );
}
