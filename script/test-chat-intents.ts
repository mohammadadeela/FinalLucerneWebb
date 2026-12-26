/** What a question means to the chat's ready answers (when the language model isn't there). */
import { detectIntent, type Intent } from "../server/chatbot/intentDetector";

const CASES: [string, Intent][] = [
  ["مرحبا", "greeting"], ["السلام عليكم", "greeting"], ["hi", "greeting"], ["Hello!", "greeting"], ["صباح الخير", "greeting"],
  ["كم التوصيل؟", "delivery_policy"], ["كم يوم التوصيل؟", "delivery_policy"], ["قديش سعر الشحن للقدس", "delivery_policy"], ["بتوصلوا على الخليل؟", "delivery_policy"], ["مرحبا، كم التوصيل؟", "delivery_policy"],
  ["How much is delivery?", "delivery_policy"], ["do you ship to Jerusalem", "delivery_policy"], ["hi, how long is shipping", "delivery_policy"],
  ["وين موقعكم؟", "location"], ["شو العنوان", "location"], ["وين المحل", "location"], ["شو ساعات الدوام؟", "location"], ["where are you located?", "location"], ["what is your address", "location"],
  ["كيف بدفع؟ في فيزا", "payment_methods"], ["طرق الدفع", "payment_methods"], ["is there cash on delivery?", "payment_methods"], ["can I pay by card, visa?", "payment_methods"],
  ["كيف أبدل المقاس", "exchange_policy"], ["how do I exchange?", "exchange_policy"], ["بدي أرجع القطعة", "return_policy"], ["can I get a refund", "return_policy"], ["الترجيع كيف؟", "return_policy"], ["بترجعوا القطع؟", "return_policy"], ["بدي أرد القطعة", "return_policy"], ["بقدر تبدلوا المقاس", "exchange_policy"], ["بوت لجو بارد", "unknown"],
  ["وينتا بوصل طلبي؟", "order_tracking"], ["إيمتى بوصل؟", "order_tracking"], ["امتى بيوصل الطلب", "order_tracking"], ["متى سيصل طلبي؟", "order_tracking"], ["طلبت مبارح، وينتا رح يوصل؟", "order_tracking"], ["متى يصل الطلب", "order_tracking"], ["When will my order arrive?", "order_tracking"], ["when does my order come", "order_tracking"],
  ["وين طلبي", "order_tracking"], ["where is my order?", "order_tracking"], ["كود خصم", "discount_code"], ["كم نقاطي", "loyalty_points"], ["عندكم عروض؟", "sales_deals"],
  ["كيف أتواصل معكم", "contact"], ["الطلب تأخر كتير", "complaint"], ["نسيت كلمة المرور", "account_help"], ["how to choose size", "size_help"],
  // the questions the chat itself offers
  ["ما الجديد لديكم؟", "product_navigation"], ["أين وصل طلبي؟", "order_tracking"], ["ساعديني في معرفة مقاسي", "size_help"], ["كم يستغرق التوصيل؟", "delivery_policy"], ["ما طرق الدفع؟", "payment_methods"], ["هل لديكم عروض وتخفيضات", "sales_deals"], ["كيف يمكنني تبديل المنتج", "exchange_policy"], ["أريد مشاهدة الأحذية", "product_navigation"],
  ["بدي بوت للجو البارد", "product_navigation"], ["show me black heels", "product_navigation"], ["asdkjh", "unknown"], ["this", "unknown"],
];

let failed = 0;
for (const [text, want] of CASES) {
  const got = detectIntent(text);
  if (got !== want) {
    failed++;
    console.error(`"${text}": ${got}, expected ${want}`);
  }
}
if (failed) {
  console.error(`chat questions: ${failed} of ${CASES.length} failed`);
  process.exit(1);
}
console.log(`chat questions: all ${CASES.length} checks passed`);
