export type Intent =
  | "greeting"
  | "product_navigation"
  | "sales_deals"
  | "order_tracking"
  | "delivery_policy"
  | "exchange_policy"
  | "return_policy"
  | "size_help"
  | "payment_methods"
  | "discount_code"
  | "loyalty_points"
  | "wishlist"
  | "account_help"
  | "location"
  | "faq"
  | "contact"
  | "privacy_terms"
  | "human_support"
  | "complaint"
  | "unknown";

function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآاٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ؤئ]/g, "ء")
    .trim();
}

/**
 * A signal word inside a message. Latin words match whole ("hi" is not in "shipping"), with a
 * plural or verb ending; Arabic ones from the start of a word, after و، ب، ال or a verb's أ، ن، ت، ي, with any ending.
 */
function pattern(signal: string): RegExp {
  const word = norm(signal).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ +/g, "\\s+");
  return /[a-z]/.test(word)
    ? new RegExp(`(?<![\\p{L}\\p{N}])${word}(?:s|es|ing|ed)?(?![\\p{L}\\p{N}])`, "u")
    : new RegExp(`(?<![\\p{L}\\p{N}])[وف]?[بلك]?(?:ال|ل|[انتي])?${word}`, "u");
}

/* ─── Intents are checked in ORDER — specific before broad ──────────────── */
const SIGNALS: [Intent, string[]][] = [

  /* 1 ── greetings */
  ["greeting", [
    "مرحبا","مرحبه","هلا","اهلا","السلام","اهلين","يسلمو","صباح","مساء","ازيك","كيف حالك",
    "hello","hi","hey","good morning","good evening","greetings","howdy","sup","yo",
  ]],

  /* 2 ── complaint */
  ["complaint", [
    "شكوى","مشكله","خطا","غلط","تاخر","ما وصل","خساره","سيء","مزعج","ما عجبني","غير راضي",
    "complaint","problem","issue","wrong","damaged","broken","late","never arrived","bad","terrible","unhappy",
  ]],

  /* 3 ── human agent */
  ["human_support", [
    "تحدث مع","اتكلم مع","اريد موظف","محتاجه مساعده بشريه","واتساب","موظف","مسؤول","خدمة العملاء","خدمة الزبائن",
    "speak to human","talk to agent","human agent","customer service","whatsapp support","real person",
  ]],

  /* 4 ── order tracking */
  ["order_tracking", [
    "وينتا يوصل","وينتا بوصل","وينتا بيوصل","وينتا رح يوصل","وينتا راح يوصل","وينتا يصل","وينتا سيصل",
    "وينتى يوصل","وينتى بوصل","وينتى بيوصل","وينتى رح يوصل","وينتى راح يوصل","وينتى يصل","وينتى سيصل",
    "ايمتى يوصل","ايمتى بوصل","ايمتى بيوصل","ايمتى رح يوصل","ايمتى راح يوصل","ايمتى يصل","ايمتى سيصل",
    "ايمتا يوصل","ايمتا بوصل","ايمتا بيوصل","ايمتا رح يوصل","ايمتا راح يوصل","ايمتا يصل","ايمتا سيصل",
    "امتى يوصل","امتى بوصل","امتى بيوصل","امتى رح يوصل","امتى راح يوصل","امتى يصل","امتى سيصل",
    "امتا يوصل","امتا بوصل","امتا بيوصل","امتا رح يوصل","امتا راح يوصل","امتا يصل","امتا سيصل",
    "متى بوصل","متى بيوصل","متى رح يوصل","متى راح يوصل","متى يصل","متى سيصل","يصل طلبي",
    "سيصل طلبي","وصل الطلب","يصل الطلب","وصول طلبي","وصول الطلب","توصل طلبيتي","وصلت طلبيتي",
    "موعد التوصيل","موعد وصول","when will my order","when does my order","order arrive","my package","my parcel",
    "وين طلبي","اين طلبي","طلبي وين","رقم الطلب","تتبع الطلب","متى يوصل","وصل طلبي","حالة الطلب","طلباتي",
    "where is my order","track my order","my order","order status","track order","shipment","my orders",
  ]],

  /* 5 ── exchange */
  ["exchange_policy", [
    "استبدال","تبديل","ابدال","ابدل","بدل","غير المقاس","تغيير المقاس","مقاس ثاني","لون ثاني","ابغى ابدل","كيف ابدل",
    "exchange","swap","change size","change color","different size","replace item","how to exchange",
  ]],

  /* 6 ── return / refund */
  ["return_policy", [
    "ارجاع","ترجيع","رجع","استرجاع","ارد القطعه","ارد المنتج","ارد الطلب","بدي ارد","اعيد القطعه","اعيد المنتج","مش عاجبني","استرداد","رد الفلوس",
    "return","refund","send back","give back","not happy","reject","money back",
  ]],

  /* 7 ── payment (before delivery: "cash on delivery") */
  ["payment_methods", [
    "الدفع","ادفع","دفع اون لاين","فيزا","كاش","بطاقه","طريقة السداد",
    "payment","pay","visa","mastercard","cash","credit card","debit card",
  ]],

  /* 8 ── delivery */
  ["delivery_policy", [
    "توصيل","شحن","توصلون","توصلوا","بتوصلو","توصلولي","توصلو",
    "delivery","deliver","shipping","ship",
  ]],

  /* 9 ── size guide */
  ["size_help", [
    "دليل المقاسات","جدول المقاسات","كيف اختار المقاس","المقاس الصح","ما هو مقاسي","معرفه مقاسي","اعرف مقاسي","اكتشف مقاسي","مقاسات المتجر",
    "size guide","size chart","what size","how to choose size","measurements","sizing","fit guide",
  ]],

  /* 10 ── discount code — before product_navigation (catches "بدي كود") */
  ["discount_code", [
    "كود خصم","كوبون خصم","بروموكود","رمز خصم","كود تخفيض","قسيمه خصم","عندكم كود","فيكم كود","بدي كود",
    "discount code","promo code","coupon code","voucher code","offer code","have a coupon","use a code","enter code",
  ]],

  /* 11 ── loyalty points — before product_navigation */
  ["loyalty_points", [
    "نقاطي","نقاط الولاء","نقاط ولاء","كيف احول نقاطي","احول نقاطي","استبدل نقاطي","كم نقاطي","رصيد نقاطي",
    "نقاط مكافاه","اكسب نقاط","نظام النقاط","برنامج الولاء","بدي نقاط","نقاط",
    "my points","loyalty points","redeem points","convert points","earn points","how many points","points balance","loyalty program","points",
  ]],

  /* 12 ── wishlist */
  ["wishlist", [
    "قائمة الامنيات","المفضله","الامنيات","المحفوظات","منتجات محفوظه","بدي احفظ","حفظ المنتج",
    "wishlist","wish list","saved items","favourites","favorites","bookmark","saved products","my wishlist",
  ]],

  /* 13 ── account / login / register */
  ["account_help", [
    "تسجيل دخول","تسجيل الدخول","حسابي","انشاء حساب","حساب جديد","نسيت كلمة المرور","تغيير كلمة المرور","بياناتي الشخصيه","ملفي الشخصي",
    "login","sign in","register","create account","sign up","forgot password","reset password","my account","account","profile settings",
  ]],

  /* 14 ── store location */
  ["location", [
    "موقعكم","محلكم","وين المحل","وين المتجر","مكانكم","عنوان","لوكيشن","كيف اوصل","ساعات العمل","ساعات الدوام","الدوام","دوامكم","فاتحين","الفرع","فروعكم",
    "where are you","where is the shop","where is the store","located","location","address","directions","opening hour","visit you","store hour","open today","physical store",
  ]],

  /* 15 ── FAQ */
  ["faq", [
    "اسئله شائعه","اسئلة","استفسارات شائعه","اكثر سؤال","سؤال متكرر",
    "faq","frequently asked","common questions","help center","questions and answers",
  ]],

  /* 16 ── contact */
  ["contact", [
    "تواصل معكم","تواصلي معكم","كيف اتواصل","معلومات التواصل","رقم الهاتف","ايميل المتجر","صفحة التواصل",
    "contact us","contact page","reach you","get in touch","email you","store email","store phone","contact info",
  ]],

  /* 17 ── privacy / terms */
  ["privacy_terms", [
    "سياسة الخصوصيه","الخصوصيه","شروط الاستخدام","الشروط والاحكام","اتفاقية المستخدم",
    "privacy policy","terms of service","terms and conditions","user agreement","data policy","legal",
  ]],

  /* 18 ── sales / deals — before product_navigation */
  ["sales_deals", [
    "تخفيضات","عروض","تنزيلات","اسعار مخفضه","اقل سعر","منتجات رخيصه","اوفر قيمه","اخر العروض","احسن سعر",
    "sales","deals","offers","discounts","on sale","clearance","cheap","best price","reduced","special offer",
  ]],

  /* 19 ── product navigation — intentionally LAST */
  ["product_navigation", [
    "بدي","أريد","اريد","عندكم","لديكم","فيكم","ما الجديد","ابي","ابغى","ودي","شوفي","بحث","بدور","بشوف",
    "show","need","want","looking","find","search","browse","view","have you","i want",
    "فستان","فساتين","حذاء","احذيه","كعب","صندل","بلوزه","بنطلون","تنوره","عبايه","جاكيت","تنورة",
    "dress","shoe","shoes","heel","heels","sandal","sandals","top","tops","pants","skirt","abaya","jacket","blouse",
  ]],
];

const PRODUCT_WORDS = [
  "فستان","فساتين","حذاء","احذيه","كعب","صندل","صنادل","بلوزه","بنطلون","تنوره",
  "عبايه","جاكيت","طقم","كارديجان","ملابس","لبس","موديل",
  "dress","shoe","shoes","heel","heels","sandal","sandals","blouse","pants","skirt",
  "abaya","jacket","suit","cardigan","clothes","outfit","item","style",
];

const PATTERNS = SIGNALS.map(([intent, words]) => [intent, words.map(pattern)] as const);
const PRODUCT_PATTERNS = PRODUCT_WORDS.map(pattern);

export function detectIntent(message: string, lastIntent?: Intent): Intent {
  const m = norm(message);
  const has = (patterns: RegExp[]) => patterns.some((p) => p.test(m));

  // A greeting counts only when nothing is asked with it ("hi, how much is delivery?").
  for (const [intent, patterns] of PATTERNS) {
    if (intent !== "greeting" && has(patterns)) return intent;
  }
  if (has(PRODUCT_PATTERNS)) return "product_navigation";
  if (has(PATTERNS.find(([intent]) => intent === "greeting")![1])) return "greeting";

  if (lastIntent === "product_navigation") return "product_navigation";

  return "unknown";
}
