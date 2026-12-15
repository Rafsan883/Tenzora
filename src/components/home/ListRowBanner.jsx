// Faded per-anime banner layer for homepage list rows.
// Absolute background only: it must never affect layout, spacing, or clicks.
// Style matches EstimatedSchedule rows exactly (opacity 20 -> 40 on hover,
// right-aligned, masked fade to the left).
export default function ListRowBanner({ anime }) {
  const src =
    anime?.bannerImage ||
    anime?.coverImage?.extraLarge ||
    anime?.coverImage?.large;
  if (!src) return null;
  return (
    <div
      aria-hidden="true"
      className="list-row-banner pointer-events-none absolute inset-0 z-0 select-none overflow-hidden"
    >
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
        className="h-full w-full object-cover object-right opacity-20 transition-all duration-300 [mask-image:linear-gradient(to_left,black_5%,transparent_70%)] [-webkit-mask-image:linear-gradient(to_left,black_5%,transparent_70%)] group-hover:scale-105 group-hover:opacity-40"
      />
    </div>
  );
}
