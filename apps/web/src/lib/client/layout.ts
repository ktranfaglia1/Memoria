/**
 * The photo grid: as many square tiles as fit, so a big screen shows bigger
 * and more photos. Three across on any phone (whatever its text size), then
 * tiles of at least 9.5rem, and 11rem on laptops and up. The page's width cap
 * keeps tiles under about 240px, which the 400px thumbnails still fill
 * sharply on a 2x screen.
 */
export const tileGrid =
  "grid gap-1 grid-cols-[repeat(auto-fill,minmax(min(7rem,30%),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]";
