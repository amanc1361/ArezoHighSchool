import Image from "next/image";
export function Artwork() {
  return (
    <figure>
      <Image src="/assets/art.webp" alt="خانه‌های پلکانی کوهستان زیر نور ماه" width={1320} height={880} sizes="(max-width: 750px) calc(100vw - 40px), 50vw" />
    </figure>
  );
}
