# WordPress থিম — আপনার সাইটের ডিজাইন, WordPress-এ

পঞ্চবিন্দুর React storefront-টা WordPress-এ হুবহু নামানো হয়েছে — একই টোকেন, একই লেআউট,
একই বাংলা কপি। কোড আছে `artifacts/wordpress-theme/panchabindu/`, আর ইনস্টল গাইড আছে
[থিমের README](../../artifacts/wordpress-theme/panchabindu/README.md)-এ।

> কেন থিম, কেন সরাসরি সাইট না: Arena-তে যুক্ত WordPress সাইটটা এই মুহূর্তে
> `invalid_site` দিচ্ছে (কানেকশন ভাঙা)। তাই এমন কিছু বানানো হয়েছে যা কানেকশন ছাড়াই
> যে কোনো WordPress-এ জিপ আপলোড করে চালানো যায় — পরে কানেকশন ঠিক হলে একই থিম ধরে
> পেজগুলো সরাসরি বসিয়ে দেওয়া যাবে।

## ১. ডিজাইন = একই টোকেন

| React storefront | WordPress থিম |
|---|---|
| `src/styles/tokens.css` | `style.css` → `:root` (একই hex, একই ৮px স্কেল, একই ছায়া) |
| Tailwind ক্লাস | হাতে লেখা `pb-*` ক্লাস (কোনো Tailwind বিল্ড লাগে না) |
| `storefront-shell.tsx` | `header.php` + `footer.php` |
| `hero-carousel.tsx` | `parts/hero.php` + `assets/js/hero.js` |
| `homepage-client.tsx` | `front-page.php` + `parts/*` |
| `shop-catalog-client.tsx` | `archive-pb_product.php` + `taxonomy-pb_product_cat.php` |
| `product-detail-client.tsx` | `single-pb_product.php` |
| `storefront-content-panel.tsx` | `inc/settings.php` (Appearance → পঞ্চবিন্দু সেটিংস) |

নিয়ম অপরিবর্তিত: **কোনো গ্রেডিয়েন্ট নয়, ব্লার নয়, ভারী ছায়া নয়, ছড়ানো hex নয়** —
সব রং টোকেন থেকে। নেভবারেও সেই আগের সিদ্ধান্তই মানা হয়েছে: নিচে আলাদা ক্যাটাগরি রেল নেই,
শুধু পিল-মেনু + সার্চ + ভাষা/মেনু আইকন; ক্যাটাগরি চিপ শুধু `/shop`-এ।

## ২. হিরো = আপনার অ্যাডমিন নিয়মেই

- ডিফল্ট **৩ সেকেন্ড**, অ্যাডমিনে ২–১৫ সেকেন্ড (`hero_rotate_seconds`)
- প্রতিটি ব্যানারে **দুটো আলাদা লিংক**: `cta_href` (বাটন) ও `image_href` (ছবিতে ক্লিক)
- হোভার/ফোকাস/ট্যাব লুকোলে থেমে যায়; `prefers-reduced-motion`-এ অটো-রোটেশন বন্ধ,
  তীর/ডট তখনো কাজ করে
- ছবি ক্রস-ফেড + আলতো পুশ-ইন; পুশ-ইনের সময়ও রোটেশনের সঙ্গে মিলিয়ে চলে

## ৩. কনটেন্ট = আপনার ডেটা

`data/catalog.json` এখন ডেমো সিড থেকে ভরা (৪ পণ্য, ৪ ক্যাটাগরি, ৩ ব্যানার, ৫ পেজ)।
প্রোডাকশন ডেটা বসাতে:

```bash
node scripts/src/wordpress-catalog-export.mjs --base https://panchabindu.bd
```

এই স্ক্রিপ্ট লাইভ `/api/storefront` পড়ে ঠিক সেই ফরম্যাটে লেখে যা `inc/seeder.php` পড়ে —
তাই থিমের অনুমান করার কিছু থাকে না। ইমপোর্ট idempotent (স্লাগ ধরে update), দুইবার চাপলে
ডুপ্লিকেট হয় না।

## ৪. যা WordPress-এ আলাদা (ইচ্ছাকৃত)

| বিষয় | সিদ্ধান্ত | কারণ |
|---|---|---|
| ঝুড়ি/চেকআউট | নেই — প্রতিটি পণ্যে **হোয়াটসঅ্যাপে অর্ডার** ও **ফোন** বাটন | WooCommerce ছাড়া হালকা রাখা; কনসাইনমেন্ট ফ্লোতে অর্ডার আসলে অপারেটরই কনফার্ম করেন |
| `/account`, `/order-tracking` | যোগাযোগ পেজে ম্যাপ করা | ওই দুটো React-এর অ্যাপ-লজিক, WordPress-এ ডেড-লিংক তৈরি না করাই ভালো |
| ক্যাটাগরি রেল | নেই (আগের PR-এর সিদ্ধান্ত) | মোবাইল/ডেস্কটপ দুটোতেই শুধু পিল-মেনু, চিপ শুধু শপে |
| ইংরেজি | হেডারের `EN` টগল, কনটেন্ট মেটা থেকে | সম্পূর্ণ i18n প্লাগইন ছাড়াই দুই ভাষার লেখা |

## ৫. যাচাই

```bash
node scripts/src/wordpress-theme-audit.mjs     # ফাইল, ফাংশন, হুক, ক্লাস, JSON
node scripts/src/wordpress-theme-preview.mjs   # স্ট্যাটিক প্রিভিউ → preview/*.html
```

`audit` যা ধরে: প্রয়োজনীয় টেমপ্লেট/ইনক্লুড আছে কি না, ডাকা প্রতিটি `pb_*()` ফাংশন
সংজ্ঞায়িত কি না, `get_template_part()`-এর টার্গেট আছে কি না, `catalog.json` বৈধ ও
প্রয়োজনীয় কী আছে কি না, টেমপ্লেটে ব্যবহৃত প্রতিটি `pb-*` ক্লাস `style.css`-এ স্টাইলড কি না,
আর JS-এর `data-pb-*` হুকের সঙ্গে টেমপ্লেটের মিল আছে কি না।

স্ট্যাটিক প্রিভিউ (WordPress ছাড়াই ডিজাইন দেখার জন্য):

```bash
python3 -m http.server 4100 --bind 0.0.0.0 --directory artifacts/wordpress-theme
# → /preview/index.html · /preview/shop.html · /preview/product.html
```

## ৬. পরের ধাপ (কানেকশন ঠিক হলে)

1. Arena-তে WordPress আবার কানেক্ট করুন (সঠিক সাইট)।
2. থিমটা আপলোড করে অ্যাক্টিভেট, `আমার সাইটের ডেটা বসান`।
3. চাইলে ওই সময়েই পেজ/মেনু/পোস্টগুলো connector দিয়ে সরাসরি সাইটে বসিয়ে দেওয়া যাবে —
   থিমের `data/catalog.json`-ই তখন সোর্স অব ট্রুথ থাকবে।
