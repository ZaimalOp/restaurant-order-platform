/**
 * The QRServing logo (D-85): the wide logo or the square QR mark, dark for light backgrounds and light (white
 * letters, blue pixels) for the dark teal ones. The picture carries the name, so its text alternative is the
 * product name from NEXT_PUBLIC_PRODUCT_NAME (rule 15).
 */
const SIZE = { logo: [1200, 258], mark: [512, 316] } as const;

export function Brand({
  kind = 'logo',
  tone = 'dark',
  height = 32,
  className = '',
  decorative = false,
}: {
  kind?: 'logo' | 'mark';
  tone?: 'dark' | 'light';
  /** Height in CSS pixels; the width follows. */
  height?: number;
  className?: string;
  /** True when the name is already written next to it. */
  decorative?: boolean;
}) {
  const [w, h] = SIZE[kind];
  const src = `/brand/${kind}${tone === 'light' ? '-light' : ''}.webp`;
  return (
    <img
      src={src}
      alt={decorative ? '' : (process.env.NEXT_PUBLIC_PRODUCT_NAME ?? '')}
      width={Math.round((height * w) / h)}
      height={height}
      className={className}
      style={{ height, width: 'auto' }}
      decoding="async"
    />
  );
}
