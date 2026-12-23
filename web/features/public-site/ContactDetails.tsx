"use client";
import { useSiteContent } from "./ContentProvider";
export function ContactDetails(){
 const {contact}=useSiteContent();
 return <address className="public-contact-details">
  {contact.phone&&<p><strong>تلفن:</strong> <a href={"tel:"+contact.phone.replace(/[۰-۹]/g,(d)=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,(d)=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^+\d]/g,"")}><bdi>{contact.phone}</bdi></a></p>}
  {contact.email&&<p><strong>ایمیل:</strong> <a href={"mailto:"+contact.email}><bdi>{contact.email}</bdi></a></p>}
  {contact.address&&<p><strong>نشانی:</strong> {contact.address}</p>}
  {contact.hours&&<p><strong>زمان مراجعه:</strong> {contact.hours}</p>}
  {!Object.values(contact).some(Boolean)&&<p>می‌توانید از فرم همین صفحه برای دفتر پیام بگذارید.</p>}
 </address>;
}
