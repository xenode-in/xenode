import { getServerProductOrigin } from "@xenode/config";
import { ArrowDown, ArrowUp, ArrowUpRight } from "lucide-react";
import { ThemeMenu } from "@xenode/ui/components/appearance";
import { Artwork } from "./Artwork";
import { Journal } from "./Journal";

export default function Home() {
  const xenode = getServerProductOrigin("drive");
  return (
    <main>
      <section className="hero" id="overview" aria-labelledby="title">
        <header>
          <a className="brand" href="#overview">
            Xenode
          </a>
          <nav aria-label="Main">
            <a href="#overview" className="current">
              Overview
            </a>
            <a href="#journal">Journal</a>
            <a href="#about">About</a>
          </nav>
          <div className="header-actions">
            <ThemeMenu />
            <a className="visit" href={xenode}>
              Visit Xenode <ArrowUpRight size={16} />
            </a>
          </div>
        </header>
        <div className="intro">
          <h1 id="title">
            Xenode <em>Labs</em>
          </h1>
          <p>Research, experiments, and product updates.</p>
          <a className="cta" href="#journal">
            Explore journal <ArrowDown size={17} />
          </a>
        </div>
        <Artwork />
      </section>
      <Journal />
      <footer>
        <span>© {new Date().getUTCFullYear()} Xenode</span>
        <a href="#about">About Labs</a>
        <a href="#overview">
          Back to top <ArrowUp size={16} />
        </a>
      </footer>
    </main>
  );
}
