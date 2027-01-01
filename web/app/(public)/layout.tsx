import "../../features/public-site/site.css";
import "../../features/public-site/redesign.css";
import "../../features/public-site/brands.css";
import "../../features/public-site/school-header.css";
import "../../features/public-site/public-compact.css";
import "../../features/public-site/home-sections.css";
import "../../features/workspace/mobile-v2.css";
export const metadata={title:"هنرستان آرزو و آموزشگاه ماهور",description:"مجموعهٔ آموزشی خود را انتخاب کنید",icons:{icon:"/assets/brands/arezo-symbol.svg",apple:"/assets/icon-192.png"},manifest:"/manifest.webmanifest"};
export default function Layout({children}:{children:React.ReactNode}){
 return <html dir="rtl" lang="fa"><body>{children}</body></html>;
}
