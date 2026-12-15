import Image from "next/image";
import type { ReactNode } from "react";
import type { MediaType } from "@/db/schema";
import { isAdultCover } from "@/lib/adult-cover";
import { AdultReveal } from "./adult-reveal";
import { isVndbImage, Poster, shouldBypassImageOptimizer } from "./poster";

/**
 * The top of a title's page, public (/titles/[slug]) and in-app (/media/[id]): the key art
 * (or, without any, the cover blurred into a wash of its own colours) dissolving into the
 * page, and the poster rising into the art with the text column starting under it. The
 * poster's shadow takes the cover's colour from --tint (src/lib/cover-tint.ts), which the
 * page sets on its root along with the wash (.cover-wash): the wash belongs to the page,
 * behind everything, not to this box, where it would paint over the sections after it.
 *
 * Adult titles (`noArt`) get the poster only: their covers are blurred by a URL fragment
 * that banners don't carry (src/lib/adult-cover.ts), and a blown-up cover would show more.
 */
export function TitleHeader({
  banner,
  cover,
  noArt = false,
  title,
  type,
  children,
}: {
  /** Wide key art (AniList banners). */
  banner: string | null;
  /** The poster; also the art, blurred, when there's no banner. */
  cover: string | null;
  noArt?: boolean;
  title: string;
  type: MediaType;
  /** The text column beside the poster. */
  children: ReactNode;
}) {
  const coverArt = noArt || banner ? null : cover;
  const art = noArt ? null : (banner ?? coverArt);
  return (
    <div>
      {/* Dissolving into the page rather than fading to a flat colour: with the wash behind it there is no seam. */}
      {art && (
        <div className="relative h-44 overflow-hidden rounded-2xl [mask-image:linear-gradient(to_bottom,black_45%,transparent)] sm:h-72">
          {art === banner ? (
            <Image
              src={banner!}
              alt=""
              fill
              priority
              sizes="(min-width: 1280px) 1280px, 100vw"
              unoptimized={shouldBypassImageOptimizer(banner!)}
              referrerPolicy={isVndbImage(banner!) ? "no-referrer" : undefined}
              className="object-cover"
            />
          ) : (
            <Image
              src={coverArt!}
              alt=""
              fill
              priority
              sizes="240px"
              unoptimized={shouldBypassImageOptimizer(coverArt!)}
              referrerPolicy={isVndbImage(coverArt!) ? "no-referrer" : undefined}
              className="scale-125 object-cover opacity-70 blur-2xl saturate-150 dark:opacity-35 dark:saturate-200"
            />
          )}
        </div>
      )}

      <header className={art ? "relative -mt-20 flex gap-5 sm:-mt-36 sm:gap-8 sm:px-8" : "flex gap-5 sm:gap-8"}>
        <div className="w-32 shrink-0 sm:w-52">
          <AdultReveal active={isAdultCover(cover)}>
            <Poster src={cover} title={title} type={type} sizes="208px" priority className="cover-glow" />
          </AdultReveal>
        </div>
        <div className={art ? "min-w-0 flex-1 pt-20 sm:pt-36" : "min-w-0 flex-1"}>{children}</div>
      </header>
    </div>
  );
}
