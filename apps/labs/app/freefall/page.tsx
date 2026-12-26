import { product } from "../voice/product";
import Showcase from "../voice/Showcase";
import { Header, pageMetadata } from "../Shell";

export const metadata = pageMetadata(
  product.name + " — Xenode Labs",
  product.description,
  product.path,
);

export default function FreefallPage() {
  return (
    <>
      <Header>
        <nav aria-label={product.name}>
          <a href="#overview">Overview</a>
          <a href="#demos">Demos</a>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
        </nav>
      </Header>
      <Showcase />
    </>
  );
}
