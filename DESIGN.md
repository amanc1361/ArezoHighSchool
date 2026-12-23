---
name: Arezo
description: Persian art-school portal and public art catalogue
colors:
  navigation: "#261a33"
  action: "#712272"
  action-hover: "#90278e"
  highlight: "#fff100"
  selected: "#efe9fa"
  canvas: "#f8f6f0"
  surface: "#ffffff"
  text: "#241938"
  secondary: "#655d70"
  border: "#e5dfeb"
  control-border: "#d8cde1"
  focus: "#155c98"
  info: "#e7f1fc"
  attention: "#fff9d5"
typography:
  body:
    fontFamily: "Vazir, Tahoma, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.8
  portal-heading:
    fontFamily: "Vazir, Tahoma, sans-serif"
    fontSize: "clamp(1.5rem, 1.15rem + .8vw, 2rem)"
    lineHeight: 1.6
  public-display:
    fontFamily: "Vazir, Tahoma, Arial, sans-serif"
    fontSize: "clamp(2.75rem, 2rem + 2.4vw, 4.75rem)"
    fontWeight: 700
    lineHeight: 1.65
  navigation-label:
    fontFamily: "Vazir, Tahoma, sans-serif"
    fontSize: ".86rem"
rounded:
  control: "10px"
  radius: "16px"
  artwork: "4px"
spacing:
  gap: "1.25rem"
  pad: "clamp(1rem, 2.5vw, 2rem)"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: ".35rem 1rem"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
  button-welcome:
    backgroundColor: "{colors.highlight}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "46px"
    padding: "10px 18px"
  navigation-current:
    backgroundColor: "{colors.highlight}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "46px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "9px 12px"
    height: "44px"
  dashboard-group:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius}"
    padding: "24px"
  artwork-label:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.action}"
    rounded: "6px"
    padding: "3px 10px"
---
# Design System: Arezo

## Overview
**Creative North Star: "Contemporary school identity programme"**

A Persian art-school identity connects original artwork with a clear daily teaching workspace. Original dark plum navigation establishes location, purple marks actions, and bright yellow marks the current destination. Original paper and white surfaces and bordered surfaces keep dense educational tasks legible.

The operational portal uses a task directory and familiar controls; public pages give existing art more space. The system preserves the existing logo, self-hosted Vazir, role permissions, and dedicated print layouts.

**Key Characteristics:**

- Persian RTL typography with self-hosted Vazir.
- Original dark plum navigation, purple actions and bright yellow current-location state.
- Flat bordered workspace surfaces and original artwork.
- Responsive task directories with familiar controls.

## Colors
The original purple, yellow, blue and warm paper palette comes from `design/tokens.css`. `web/theme.css` must not override brand colors.

### Primary
Dark plum navigation anchors the right rail and dark welcome surface. Purple action and its original hover value identify primary controls. Focus blue identifies keyboard position.

### Secondary
Bright yellow marks the desktop current destination and welcome action. Pale lavender selected surfaces support secondary grouping; info blue and attention cream provide contextual backgrounds.

### Neutral
Canvas surrounds white surfaces; text and secondary define the reading hierarchy; border separates records and panels. Error treatment remains feature-specific; this documentation does not introduce a universal validation style.

## Typography
**Display / Body / Label Fonts:** self-hosted Vazir, Tahoma, sans-serif; public styles additionally include Arial. `/assets/vazir.woff2` loads with `font-display: swap`. Keep Persian right-to-left flow, normal letter spacing, and logical inline properties.

### Hierarchy
- **Display:** public hero uses the `public-display` role; mobile changes to `clamp(2.5rem, 2rem + 2vw, 3rem)` with line-height 1.5.
- **Headline:** portal page title uses `portal-heading`; mobile uses 1.5rem.
- **Title:** dashboard group headings are 1rem, weight 600; public card titles are 1.2rem.
- **Body:** base is 1rem/1.8; workspace body is .95rem and page help .9rem/1.9.
- **Label:** desktop rail uses .86rem, nested rail .8rem, account metadata .75rem. There is no monospace label system.

## Layout
Desktop workspace has a 264px right navigation rail and a flexible content column. Body gutters are `clamp(24px, 3vw, 48px)`; dashboard content caps at 1400px. At 751–1100px the rail is 228px, gutters are 24px, and welcome and shortcut grids stack. At up to 750px the workspace becomes one column with 18px gutters, bottom navigation, and safe-area bottom clearance. Dashboard groups use two columns on desktop and one on mobile; groups with more than six entries span both desktop columns and arrange their links in two columns; shortcuts use three columns before stacking.

Public containers are `min(1280px, calc(100% - 96px))`, with 64px total gutters at 751–1200px, 40px on mobile, and 32px at up to 360px. Public sections use 80px block spacing, reduced to 48px on mobile. The public hero pairs text with original artwork, then stacks at 750px. At 1600px the workspace body caps at 1600px. Entry pages share the 1280px maximum and stack at 750px.

The redesigned workspace composition is screen-only. Keep existing exam and report print rules, page sizes, and document geometry intact; these screen breakpoints are not print rules.

## Elevation & Depth
Workspace depth primarily uses flat white surfaces, 1px borders, and tonal backgrounds. Do not add shadows to ordinary form controls or dashboard groups.

**Shadow Vocabulary:** public artwork retains `0 20px 40px var(--stage-shadow)` where the base selector applies; stage-shadow resolves to `#29173521`. The mobile public navigation retains `0 16px 30px var(--nav-shadow)` with nav-shadow `#261a3324`. Existing gallery interaction may retain `0 12px 35px var(--gallery-shadow)`; the inherited gallery-shadow is `#0007`.

Motion uses 160ms color/border transitions, 220ms transforms, and `cubic-bezier(.16, 1, .3, 1)`. Interactive lift is -2px where implemented; press is +1px. Public art scales to 1.025 over 500ms, and hero copy enters over 650ms. Reduced-motion sets shared durations to zero and disables those public image transitions and hero animation.

## Shapes
Controls use 10px corners; standard surfaces use 16px. Dashboard shortcut cards use 12px; the welcome panel uses 20px desktop and 16px mobile. Public art frames use restrained 4px corners; artwork labels use 6px. Preserve specialized checkbox, file input, rich editor, calendar, and print geometry.

## Components
**Buttons — clear action with restrained motion.** Primary buttons are purple with white text, a 44px common minimum height, and 10px corners. Hover uses the original purple hover color; active moves down 1px; disabled native buttons have .5 opacity and a not-allowed cursor. Public primary actions use 48px height and 12px 20px padding. Welcome actions use yellow, dark text, 46px minimum height, and attention-colored hover.

**Inputs — bordered, readable fields.** Input boundaries use `--control-border` (`#d8cde1`, original field-border color); the workspace maps `--ui-control-border` to it, and authentication and public fields share it. Panel and table separators retain the lighter `--border`. Shared workspace text controls use white surfaces, 10px corners, 9px 12px padding, and 44px minimum height. Textareas start at 96px and resize vertically. Workspace field focus uses a 2px focus outline with 2px offset and focus-colored border; other shared interactive elements use 3px outlines and 3px offset. Mobile text controls use 1rem. Preserve each feature's error messages and error styling.

**Navigation — stable location and disclosed groups.** Desktop links and group summaries are at least 46px high; nested links are at least 44px. Current desktop links are yellow with dark text. Mobile current links use dark plum (`#432d4e`) with yellow text, and bottom targets are at least 52px. Group summaries disclose the existing role-aware links. Public links use a 2px animated underline on hover/current state.

**Cards — tasks before ornament.** Dashboard groups use a 1px border, 16px corners, and 24px padding (20px mobile). Shortcut cards use 12px corners and 20px padding (16px mobile), turning their border purple and lifting 2px on hover. Public catalogue cards retain artwork and metadata without a surrounding card border.

**Chips — quiet classification.** Artwork labels use pale green, purple text, .8rem type, 6px corners, and 3px 10px padding. Public filter pills use white surfaces and 8px corners; do not infer identical states for every feature's filter implementation.

**Role-aware directory — one task language.** Dashboard groups and navigation use the existing permission-filtered entries. Directory rows are at least 48px high, separated by borders; hover turns text purple and moves the directional mark 3px toward the RTL destination. Preserve the existing labels and access decisions.

## Do's and Don'ts
### Do:

- **Do** use semantic colors from web/theme.css after the legacy token import.
- **Do** keep Persian RTL flow and the self-hosted /assets/vazir.woff2 font.
- **Do** retain 44px minimum common controls and visible keyboard focus.
- **Do** keep screen composition inside its screen scope and preserve dedicated print dimensions.
- **Do** use the existing logo and artwork with their existing provenance.

### Don't:

- **Don't** replace the original brand palette. design/tokens.css is the authoritative source.
- **Don't** invent metrics, testimonials, artwork, or permission-dependent links.
- **Don't** apply the public hero scale to dense operational forms.
- **Don't** replace existing exam and report print geometry with portal layout rules.

Public hero and logo assets use Next.js Image with responsive sizes; externally hosted or uploaded CMS paths retain unoptimized delivery to preserve existing source support. Original artwork files remain unchanged.

## Operational collections

Simple operational directories use `RecordList` and `RecordRow`: one bordered collection with aligned identity, labeled metadata, status, and explicit actions. Wide individual cards with distant actions are replaced by continuous rows. At collection widths below 1000px, rows regroup; below 600px, each record stacks in reading order with a dedicated action area. Existing semantic palette and Vazir remain authoritative. Global and current-page search must be labeled distinctly, and counts must preserve their actual scope. See `docs/list-redesign.md` for the implemented routes and verification limits.

Collections choose their columns from actual content: full identity/metadata/status/actions, metadata with actions, simple identity/actions, read-only identity/metadata/status, or identity/metadata alone. Do not invent repeated status or description text to fill unused columns. A read-only view omits an unavailable action column. Local search uses a 100-character input, filters immediately, and persists the phrase on blur/Enter; URL navigation restores its state. See `docs/list-design-deep-review.md` for the source-based review and remaining visual validation.

## هویت عمومی بر اساس PDF کاربر — ۱۸ دسامبر ۲۰۲۶

برای صفحهٔ انتخاب مجموعه و سایت‌های عمومی `/arezo` و `/mahour`، فایل «صفحات وب.pdf» مرجع صریح کاربر است. رنگ‌های مختص این سطح: بنفش `#90278E`، آبی `#1A92D1`، زرد `#FFF200`، مشکی `#231F20` و سبز `#006838`. این متغیرها با پیشوند `--brand-` تعریف می‌شوند؛ توکن‌های میزکار همان مقادیر قبلی هستند.

لوگوها، نوشتهٔ خوش‌نویسی و آیکون رشته‌ها از خود PDF به SVG استخراج شده‌اند. ابعاد مرجع افقی ۱۰۲۴×۷۶۸ و عمودی ۴۵۰×۷۶۸ است. دو گزینهٔ آرزو و ماهور نمایش داده می‌شوند؛ گزینهٔ سومِ تصویر طبق درخواست کاربر حذف شده است. اندازه‌گذاری و منبع دارایی‌ها در [راهنمای تطبیق PDF](docs/public-brands-pdf.md) ثبت شده‌اند. این پیاده‌سازی هنوز در مرورگر مقایسه نشده است.

تصحیح صفحهٔ اصلی آرزو: هدر و فوتر آرزو باید با محتوای موجود هماهنگ باشند، نه به شکل کادر سفیدِ مستقل با عرض ثابت PDF. لوگوی برداریِ PDF حفظ می‌شود؛ زمینهٔ کرم و شبکهٔ محتوای قبلی (حداکثر ۱۲۸۰ پیکسل) مبنای چیدمان است. منوی دسکتاپ آشکار و منوی موبایل جمع‌شونده است. این استثنا از بازخورد صریح کاربر روی تصویر `/arezo` آمده است.


تکمیل ۱۹ دسامبر: هر مرکز محتوای منتشرشده/پیش‌نویس و هویت چاپ خودش را دارد. لوگو و منوی قابل ویرایش باید در خروجی همان مرکز استفاده شوند. صفحات داخلی یک حاشیهٔ افقی دارند. ورودی انتخاب مجموعه به محتوای API وابسته نیست. ماهور معرفی قابل ویرایش دارد و اطلاعات رسمیِ نامعلوم باید خالی بماند. فرم تماس کد ثبت و صندوق مرکز دارد؛ موفقیت فقط پس از پاسخ سرور اعلام می‌شود.

## مسیر آزمون و کارنامه — ۱۹ دسامبر ۲۰۲۶

حالت این سطوح Operate است. در آزمون، سؤال فعلی و زمان بر صفحه اولویت دارند و تحویل نهایی مرحلهٔ جداگانهٔ مرور است. در تصحیح، پاسخ هنرجو و ورودی معیارها کنار هم‌اند؛ اولین سؤال بدون نمره نقطهٔ شروع است و ذخیره و بعدی مسیر معمول است. کارنامه مرحلهٔ جداگانهٔ بررسی و تأیید دارد. خالی بودن نمره هرگز صفر فرض نمی‌شود. سوابق و عملیات تخصصی در جزئیات با نام روشن باقی می‌مانند. دفتر نمره در نمای تک‌فعالیت شروع می‌شود. نمایش موبایل کارنامه ردیفی است؛ جدول چاپ حفظ می‌شود. مبنا، همان وزیر و پالت عملیاتی موجود است و هیچ پذیرش بصری اجرایی برای این تغییر ثبت نشده است.
