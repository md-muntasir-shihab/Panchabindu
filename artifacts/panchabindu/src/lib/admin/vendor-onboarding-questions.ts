/**
 * The 15-question consignment onboarding agreement — ONE definition, shared byte-for-byte
 * by the browser and the API (guarded by scripts/src/shared-parity.test.mjs).
 *
 * Why this file exists: the question list used to be written twice, and the two copies had
 * drifted. The panel asked for `q11_no_direct_customer_contact` while the server validated
 * `q11_no_customer_contact` (plus q12-q14 differences), so a fully answered onboarding form
 * was rejected as incomplete and no vendor could ever be onboarded through the wizard.
 *
 * Admins edit these answers from the Vendors panel; the vendor only reads them on their
 * profile. Editing is gated by the vendor's capability flags, not by a second copy of the text.
 */
export const VENDOR_ONBOARDING_15_QUESTIONS: Array<{
  key: string;
  questionBn: string;
  placeholderBn: string;
}> = [
  {
    key: 'q1_business_name',
    questionBn: '১. প্রতিষ্ঠানের নাম ও ট্রেড লাইসেন্স/এনআইডি নম্বর কী?',
    placeholderBn: 'যেমন: রূপগঞ্জ উইভার্স, NID: 19922690001',
  },
  {
    key: 'q2_product_category',
    questionBn: '২. আপনার মূল পণ্যের ক্যাটাগরি ও নিজস্ব উৎপাদন কি না?',
    placeholderBn: 'হাতে বোনা জামদানি ও তাঁত শাড়ি (নিজস্ব কারখানা)',
  },
  {
    key: 'q3_consignment_agreement',
    questionBn: '৩. ১৮-দফা কনসাইনমেন্ট নীতিমালা (অগ্রিম ছাড়া পণ্য জমা ও বিক্রির পর পেমেন্ট)-এ সম্মত কি?',
    placeholderBn: 'হ্যাঁ, সম্পূর্ণ সম্মত',
  },
  {
    key: 'q4_ownership_clause',
    questionBn: '৪. পণ্য বিক্রি না হওয়া পর্যন্ত মালিকানা সাপ্লায়ারের থাকবে—এই শর্তে সম্মত কি?',
    placeholderBn: 'হ্যাঁ, সম্মত',
  },
  {
    key: 'q5_three_tier_pricing',
    questionBn: '৫. ৩-স্তরের মূল্য নির্ধারণ (কেনা দাম + আপনার লাভ = আপনার প্রদেয়)-এ সম্মত কি?',
    placeholderBn: 'হ্যাঁ, সম্মত',
  },
  {
    key: 'q6_escrow_hold_days',
    questionBn: '৬. ডেলিভারির পর রিটার্ন যাচাইয়ের জন্য নির্ধারিত এসক্রো হোল্ড পিরিয়ড (যেমন ৭ দিন)-এ সম্মত কি?',
    placeholderBn: 'হ্যাঁ, ৭ দিন হোল্ড পিরিয়ডে সম্মত',
  },
  {
    key: 'q7_defect_liability',
    questionBn: '৭. উৎপাদনগত ত্রুটি বা নিম্নমানের কারণে রিটার্ন হলে সাপ্লায়ার লেজার থেকে সমন্বয়ে সম্মত কি?',
    placeholderBn: 'হ্যাঁ, ছবি/ভিডিও প্রমাণ সাপেক্ষে সম্মত',
  },
  {
    key: 'q8_qc_inspection',
    questionBn: '৮. গুদামে পণ্য পাঠানোর সময় ১০০% কিউসি (QC) ও ভিডিও রেকর্ডিং প্রক্রিয়ায় সম্মত কি?',
    placeholderBn: 'হ্যাঁ, সম্মত',
  },
  {
    key: 'q9_lead_time_days',
    questionBn: '৯. স্টক শেষের সতর্কতা পাওয়ার পর কত দিনের মধ্যে নতুন স্টক পাঠাতে পারবেন (Lead Time)?',
    placeholderBn: '৩ কার্যদিবসের মধ্যে',
  },
  {
    key: 'q10_packaging_standard',
    questionBn: '১০. প্রতিটি পণ্যে আপনার ইন্টারনাল ভেন্ডর SKU ট্যাগ সংযুক্ত করে পাঠাতে পারবেন কি?',
    placeholderBn: 'হ্যাঁ, প্রতিটি পিসে SKU স্টিকার থাকবে',
  },
  {
    key: 'q11_no_customer_contact',
    questionBn: '১১. পার্সেলে সাপ্লায়ারের নিজস্ব নাম/ফোন/কার্ড না দেওয়ার গোপনীয়তা শর্তে সম্মত কি?',
    placeholderBn: 'হ্যাঁ, সম্পূর্ণ ব্র্যান্ড-নিরপেক্ষ থাকবে',
  },
  {
    key: 'q12_payout_channel',
    questionBn: '১২. আপনার পেআউট গ্রহণের মাধ্যম (বিকাশ মার্চেন্ট/পার্সোনাল বা ব্যাংক হিসাব) কী?',
    placeholderBn: 'বিকাশ পার্সোনাল: 01711223344',
  },
  {
    key: 'q13_return_pickup',
    questionBn: '১৩. অবিক্রিত বা চুক্তি সমাপ্তির পর অবশিষ্ট স্টক কত দিনের মধ্যে ফেরত নেবেন?',
    placeholderBn: '৭ কার্যদিবসের মধ্যে',
  },
  {
    key: 'q14_emergency_contact',
    questionBn: '১৪. জরুরি যোগাযোগের জন্য বিকল্প মোবাইল নম্বর ও ঠিকানা কী?',
    placeholderBn: 'রূপগঞ্জ, নারায়ণগঞ্জ — 01811223344',
  },
  {
    key: 'q15_contract_closure_audit',
    questionBn: '১৫. সব বকেয়া ও স্টক অডিট নিষ্পত্তি ছাড়া অ্যাকাউন্ট ক্লোজ হবে না—এই শর্তে সম্মত কি?',
    placeholderBn: 'হ্যাঁ, চূড়ান্ত অডিট শর্তে সম্মত',
  },
];
