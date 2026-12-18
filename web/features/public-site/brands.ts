export type BrandKey = "arezo" | "mahour";
export const brands = {
  arezo: { key: "arezo", title: "هنرستان آرزو", center: "school", root: "/arezo", programs: "رشته‌های هنرستان" },
  mahour: { key: "mahour", title: "آموزشگاه ماهور", center: "academy", root: "/mahour", programs: "دوره‌های آموزشگاه" },
} as const;
export type Brand = (typeof brands)[BrandKey];
export const brandAssets = "/assets/brands/";
export const schoolSubjects = [
  { key: "tailoring", title: "طراحی و دوخت" },
  { key: "computer", title: "کامپیوتر" },
  { key: "graphics", title: "گرافیک" },
  { key: "animation", title: "انیمیشن" },
  { key: "painting", title: "نقاشی" },
  { key: "photography", title: "عکاسی" },
  ...Array.from({ length: 6 }, () => ({ key: "printing", title: "چاپ" })),
];
export const academySubjects = ["تجربی", "ریاضی", "انسانی", "هنر", "زبان", "فنی حرفه‌ای"];
export const academyPracticalSubjects = ["طراحی صنعتی", "طراحی لباس", "هنرهای نمایشی", "گرافیک", "نقاشی", "عکاسی", "موسیقی"];
export function scopedHref(brand: Brand, href: string) {
  if (href === "/login") return "/login/" + brand.center;
  if (href === "/") return brand.root;
  if (href.startsWith("/") && !href.startsWith("//") && !/^\/(?:api|assets|workspace|login|arezo|mahour)(?:\/|$)/.test(href)) return brand.root + href;
  return href;
}
