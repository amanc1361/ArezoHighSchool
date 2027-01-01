import "../../features/public-site/site.css";
import { vazir } from "../../lib/font";
import "../../features/public-site/redesign.css";
import "../../features/public-site/brands.css";
import "../../features/public-site/school-header.css";
import "../../features/public-site/public-compact.css";
import "../../features/public-site/home-sections.css";
/* mobile-v2 belongs to the workspace; public pages use no m2 classes and
   were paying ~74KB of panel CSS on the home page. */
export const metadata={title:"هنرستان آرزو و آموزشگاه ماهور",description:"مجموعهٔ آموزشی خود را انتخاب کنید",icons:{icon:"/assets/brands/arezo-symbol.svg",apple:"/assets/icon-192.png"},manifest:"/manifest.webmanifest"};
export default function Layout({children}:{children:React.ReactNode}){
 return <html dir="rtl" lang="fa" className={vazir.variable}><body>{children}</body></html>;
}
