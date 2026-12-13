import { cn } from "@/lib/utils";

/**
 * The immersionlog cat: a black pixel-art cat in orange headphones, reading manga
 * (public/mascot/reading.webp, 160px, 64 frames). Pixel art, so it's only drawn at sizes
 * that keep its grid whole, with pixelated scaling, and as its first frame for anyone who
 * asked for reduced motion. Decorative: an empty alt keeps it out of screen readers.
 *
 * The sprite's feet sit 2px above the bottom of its frame (at 160px), so `perched` pulls
 * it down by that much: set on a card's top edge, it sits on the card rather than hovering.
 */
export function Mascot({ size = 80, perched = false, className }: { size?: 80 | 120 | 160; perched?: boolean; className?: string }) {
  return (
    <picture className={cn("pointer-events-none block shrink-0 select-none", className)} style={{ width: size, height: size }}>
      <source srcSet="/mascot/reading-still.webp" media="(prefers-reduced-motion: reduce)" />
      {/* A plain img: next/image would re-encode the animation away. */}
      <img
        src="/mascot/reading.webp"
        alt=""
        width={size}
        height={size}
        draggable={false}
        className="size-full [image-rendering:pixelated]"
        style={perched ? { transform: `translateY(${(2 * size) / 160}px)` } : undefined}
      />
    </picture>
  );
}
