import { BrandSelection } from "../../features/public-site/BrandSelection";

export const metadata = {
  title: "هنرستان آرزو و آموزشگاه ماهور",
  description: "مجموعهٔ آموزشی خود را انتخاب کنید: هنرستان آرزو یا آموزشگاه ماهور",
};

// The entry page has no user or database state: generate it at build time.
export default function EntryPage() {
  return <main id="main"><BrandSelection /></main>;
}
