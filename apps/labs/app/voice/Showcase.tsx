import Image from "next/image";
import { ArrowDown, AudioLines, Eye, Hand, Mic, Play } from "lucide-react";
import { product } from "./product";
import Demo from "./Demo";
import s from "./voice.module.css";

export default function Showcase() {
  return (
    <main className={s.page}>
      <section id="overview" className={s.hero}>
        <div className={s.copy}>
          <div className={s.platform}>
            <span aria-hidden="true" />
            Voice assistant for {product.platform}
          </div>
          <h1
            style={{
              fontSize:
                "min(158px, " +
                Math.min(24, 165 / product.name.length) +
                "cqw)",
            }}
          >
            {product.name}
          </h1>
          <p>{product.description}</p>
          <div className={s.actions}>
            <a href="#demos">
              <Play size={17} fill="currentColor" />
              Try the demos
            </a>
            <a href="#pricing">
              View pricing <ArrowDown size={17} />
            </a>
          </div>
        </div>
        <div className={s.visual} aria-hidden="true">
          <Image
            src="/voice.webp"
            alt=""
            unoptimized
            width={1600}
            height={1600}
            loading="eager"
          />
          <div className={s.pill}>
            <span>
              <Mic size={20} />
            </span>{" "}
            Listening
            <div>
              {[6, 11, 18, 10, 24, 32, 17, 10, 22, 28, 14, 7, 12, 18, 8, 5].map(
                (height, i) => (
                  <i
                    key={i}
                    style={{ height, animationDelay: -i * 0.17 + "s" }}
                  />
                ),
              )}
            </div>
          </div>
        </div>
      </section>
      <Demo />
      <section id="features" className={s.section}>
        <h2>Hands-free control</h2>
        <div className={s.features}>
          <article>
            <AudioLines />
            <h3>Keep talking</h3>
            <p>
              Give a follow-up instruction or correct a word while{" "}
              {product.name} works. You can leave the mic on between requests.
            </p>
          </article>
          <article>
            <Eye />
            <h3>Ask about your screen</h3>
            <p>
              Refer to “the second one” in a list or ask where a control is.{" "}
              {product.name} can draw right over the window to show you.
            </p>
          </article>
          <article>
            <Hand />
            <h3>Interrupt anytime</h3>
            <p>
              Say “wait” to pause a task, “continue” to pick it up again or
              “stop” to end it. Say “go to sleep” when you’re done.
            </p>
          </article>
        </div>
      </section>
      <section id="pricing" className={s.section}>
        <h2>Pricing</h2>
        <div className={s.price}>
          <h3>{product.price ?? "Pricing to be announced"}</h3>
          <p>
            {product.name} supports a model on your PC or a cloud provider with
            your own API key. Cloud providers may charge separately for usage.
          </p>
        </div>
      </section>
    </main>
  );
}
