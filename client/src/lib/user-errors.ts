export type UiLanguage = "ar" | "en";

const GENERIC_ERROR = {
  ar: "حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى بعد قليل. نحن نعمل على حل المشكلة.",
  en: "Something went wrong. Please try again in a moment. We're working to fix the problem.",
};

const ERROR_TITLE = {
  ar: "حدث خطأ",
  en: "Something went wrong",
};

const NETWORK_ERROR = {
  ar: "تعذّر الاتصال بالخدمة. تحقّق من اتصال الإنترنت ثم حاول مرة أخرى.",
  en: "We couldn't connect to the service. Check your internet connection and try again.",
};

const ERROR_MESSAGES: Record<string, { ar: string; en: string }> = {
  internal_server_error: GENERIC_ERROR,
  "internal server error": GENERIC_ERROR,
  "failed to fetch": NETWORK_ERROR,
  "network request failed": NETWORK_ERROR,
  "network_error": NETWORK_ERROR,
  "auth/network-request-failed": NETWORK_ERROR,
  unauthorized: {
    ar: "انتهت جلسة تسجيل الدخول. يرجى تسجيل الدخول مرة أخرى.",
    en: "Your session has expired. Please sign in again.",
  },
  "session_expired": {
    ar: "انتهت جلسة تسجيل الدخول. يرجى تسجيل الدخول مرة أخرى.",
    en: "Your session has expired. Please sign in again.",
  },
  account_blocked: {
    ar: "هذا الحساب محظور. يرجى التواصل مع الدعم للمساعدة.",
    en: "This account is blocked. Please contact support for help.",
  },
  email_not_found: {
    ar: "البريد الإلكتروني غير مسجّل.",
    en: "This email address is not registered.",
  },
  phone_not_found: {
    ar: "هذا الرقم غير مسجّل للدخول بالهاتف. يمكنك إنشاء حساب جديد به.",
    en: "This number is not signed up for phone login. You can create a new account with it.",
  },
  phone_not_registered: {
    ar: "لا يوجد حساب دخول بهذا الرقم بعد. يمكنك إنشاء حساب جديد به حتى لو استخدمته سابقاً لإتمام طلب.",
    en: "There is no phone sign-in account for this number yet. You can create one even if the number was previously used at checkout.",
  },
  invalid_password: {
    ar: "كلمة المرور غير صحيحة.",
    en: "The password is incorrect.",
  },
  email_taken: {
    ar: "البريد الإلكتروني مستخدم بالفعل. يرجى تسجيل الدخول.",
    en: "This email is already registered. Please sign in.",
  },
  phone_taken: {
    ar: "رقم الهاتف مستخدم بالفعل. يرجى تسجيل الدخول.",
    en: "This phone number is already registered. Please sign in.",
  },
  invalid_token: {
    ar: "تعذّر تسجيل الدخول بهذا الحساب. يرجى المحاولة مرة أخرى.",
    en: "We couldn't sign you in with that account. Please try again.",
  },
  no_email: {
    ar: "هذا الحساب لا يحتوي على بريد إلكتروني. يرجى التسجيل بالبريد الإلكتروني أو برقم الهاتف.",
    en: "That account has no email address. Please sign up with your email or phone number.",
  },
  try_again: {
    ar: "تعذّر إكمال العملية الآن. يرجى المحاولة مرة أخرى بعد قليل.",
    en: "We couldn't finish that right now. Please try again in a moment.",
  },
  service_unavailable: {
    ar: "هذه الطريقة غير متاحة حالياً. يرجى استخدام طريقة أخرى.",
    en: "This way of signing in is currently unavailable. Please use another one.",
  },
  google_account: {
    ar: "هذا الحساب مسجّل عن طريق Google. يرجى المتابعة عبر Google.",
    en: "This account was made with Google. Please continue with Google.",
  },
  invalid_code: {
    ar: "رمز التحقق غير صحيح أو منتهي الصلاحية.",
    en: "The verification code is invalid or has expired.",
  },
  code_expired: {
    ar: "انتهت صلاحية رمز التحقق. يرجى طلب رمز جديد.",
    en: "The verification code has expired. Please request a new one.",
  },
  too_many_attempts: {
    ar: "تم إجراء محاولات كثيرة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.",
    en: "Too many attempts were made. Please wait and try again.",
  },
  otp_cooldown: {
    ar: "يرجى الانتظار 30 ثانية قبل طلب رسالة أخرى.",
    en: "Please wait 30 seconds before requesting another message.",
  },
  otp_limit_reached: {
    ar: "تم إرسال رسالتين بالفعل. يرجى المحاولة مرة أخرى بعد انتهاء صلاحية الرمز.",
    en: "Two messages have already been sent. Please try again after the code expires.",
  },
  send_failed: {
    ar: "تعذّر إرسال الرسالة حالياً. يرجى المحاولة مرة أخرى بعد قليل.",
    en: "We couldn't send the message right now. Please try again shortly.",
  },
  verification_failed: {
    ar: "تعذّر التحقق من الرمز. يرجى المحاولة مرة أخرى.",
    en: "We couldn't verify the code. Please try again.",
  },
  phone_auth_disabled: {
    ar: "تسجيل الدخول بالهاتف غير متاح حالياً.",
    en: "Phone sign-in is currently unavailable.",
  },
  firebase_sms_disabled: {
    ar: "خدمة رسائل Firebase غير متاحة حالياً.",
    en: "Firebase SMS is currently unavailable.",
  },
  twilio_sms_disabled: {
    ar: "خدمة رسائل SMS غير متاحة حالياً.",
    en: "SMS verification is currently unavailable.",
  },
  whatsapp_not_configured: {
    ar: "خدمة واتساب غير متاحة حالياً. يرجى المحاولة لاحقاً.",
    en: "WhatsApp verification is currently unavailable. Please try again later.",
  },
  twilio_sms_not_configured: {
    ar: "خدمة الرسائل غير متاحة حالياً. يرجى المحاولة لاحقاً.",
    en: "SMS verification is currently unavailable. Please try again later.",
  },
  password_too_short: {
    ar: "يجب أن تتكوّن كلمة المرور من 6 أحرف على الأقل.",
    en: "Password must be at least 6 characters.",
  },
  already_used_by_user: {
    ar: "تم استخدام هذا الرمز مسبقاً.",
    en: "This code has already been used.",
  },
  out_of_stock: {
    ar: "أحد المنتجات غير متوفر بالكمية المطلوبة. يرجى مراجعة السلة.",
    en: "An item is unavailable in the requested quantity. Please review your cart.",
  },
  payment_failed: {
    ar: "تعذّر إتمام عملية الدفع. لم يتم تأكيد الطلب، يرجى المحاولة مرة أخرى.",
    en: "We couldn't complete the payment. The order was not confirmed; please try again.",
  },
  slug_taken: {
    ar: "في فئة ثانية بنفس الرابط. غيّر الرابط (slug).",
    en: "Another category already uses this link. Change the slug.",
  },
  "code already exists": {
    ar: "هذا الكود موجود من قبل. اختر كوداً آخر.",
    en: "This code already exists. Please choose another one.",
  },
  "code and discount percent are required": {
    ar: "اكتب الكود ونسبة الخصم.",
    en: "Enter the code and the discount percent.",
  },
  "discount percent must be between 1 and 100": {
    ar: "يجب أن تكون نسبة الخصم بين 1 و100.",
    en: "The discount must be between 1 and 100 percent.",
  },
  "discount percent must be between 1 and 99": {
    ar: "يجب أن تكون نسبة الخصم بين 1 و99.",
    en: "The discount must be between 1 and 99 percent.",
  },
  "discount price must be lower than price": {
    ar: "يجب أن يكون سعر الخصم أقل من السعر الأصلي.",
    en: "The sale price must be lower than the price.",
  },
  "product price must be greater than 0": {
    ar: "يجب أن يكون السعر أكبر من صفر.",
    en: "The price must be greater than 0.",
  },
  "product not found": {
    ar: "هذا المنتج غير موجود. ربما تم حذفه.",
    en: "This product isn't here. It may have been deleted.",
  },
  "order not found": {
    ar: "هذا الطلب غير موجود. ربما تم حذفه.",
    en: "This order isn't here. It may have been deleted.",
  },
  "invoice not found": {
    ar: "هذه الفاتورة غير موجودة. ربما تم حذفها.",
    en: "This invoice isn't here. It may have been deleted.",
  },
  "file too large. max 25mb per image": {
    ar: "الصورة كبيرة. الحد الأقصى 25 ميجابايت لكل صورة.",
    en: "The photo is too large. At most 25 MB each.",
  },
  "file too large. max 500mb per video": {
    ar: "الفيديو كبير. الحد الأقصى 500 ميجابايت.",
    en: "The video is too large. At most 500 MB.",
  },
  "image upload failed. please try again": {
    ar: "تعذّر رفع الصورة. يرجى المحاولة مرة أخرى.",
    en: "The photo couldn't be uploaded. Please try again.",
  },
  "api route not found": {
    ar: "هذه الخدمة غير متاحة حالياً. يرجى تحديث الصفحة والمحاولة مرة أخرى.",
    en: "This service is currently unavailable. Refresh the page and try again.",
  },
};

const TECHNICAL_ERROR_PATTERN = /(?:failed\s+query|\bselect\b[\s\S]*\bfrom\b|\binsert\s+into\b|\bupdate\s+.+\s+set\b|\bdelete\s+from\b|params?:|postgres|database\s+(?:error|query)|column\s+.+\s+does\s+not\s+exist|relation\s+.+\s+does\s+not\s+exist|constraint|syntax\s+error|econn\w+|enotfound|socket|stack|at\s+\w+\s*\(|node_modules|<html|<!doctype|firebase:\s*error|twilio.*(?:sid|token)|api[_ -]?key|unauthorized-domain)/i;

export function currentUiLanguage(): UiLanguage {
  if (typeof document !== "undefined") {
    return document.documentElement.lang === "en" ? "en" : "ar";
  }
  return "ar";
}

function extractMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const value = error as any;
    return String(value?.payload?.message || value?.message || value?.error || "");
  }
  return "";
}

function normalizeMessage(raw: string): string {
  let message = raw.trim();
  message = message.replace(/^\d{3}:\s*/, "");

  if (message.startsWith("{") && message.endsWith("}")) {
    try {
      const parsed = JSON.parse(message);
      message = String(parsed?.message || parsed?.error?.message || "");
    } catch {}
  }

  return message.trim();
}

function mapKnownMessage(message: string, language: UiLanguage): string | undefined {
  const normalized = message.toLowerCase().replace(/[.!]+$/, "").trim();
  const exact = ERROR_MESSAGES[normalized] || ERROR_MESSAGES[message];
  if (exact) return exact[language];

  // A status is the whole message; the same digits inside one are a price, a code or an invoice's number.
  const status = normalized.match(/^(?:http|error|status)?[\s:]*(\d{3})$/)?.[1];
  if (status === "429" || /too[ _]many|rate.?limit/.test(normalized)) return ERROR_MESSAGES.too_many_attempts[language];
  if (/network|failed to fetch|load failed|offline/.test(normalized)) return NETWORK_ERROR[language];
  if (status === "401" || /unauthori[sz]ed|not authenticated/.test(normalized)) return ERROR_MESSAGES.unauthorized[language];
  if (/invalid.*(?:code|otp)|expired.*(?:code|otp)/.test(normalized)) return ERROR_MESSAGES.invalid_code[language];
  if (/out of stock|insufficient stock|not enough stock/.test(normalized)) return ERROR_MESSAGES.out_of_stock[language];
  if (/payment.*(?:failed|declined)|card.*declined/.test(normalized)) return ERROR_MESSAGES.payment_failed[language];
  return undefined;
}

export function userFriendlyErrorMessage(error: unknown, language: UiLanguage = currentUiLanguage()): string {
  const message = normalizeMessage(extractMessage(error));
  if (!message) return GENERIC_ERROR[language];

  const mapped = mapKnownMessage(message, language);
  if (mapped) return mapped;

  if (TECHNICAL_ERROR_PATTERN.test(message) || message.length > 240) {
    return GENERIC_ERROR[language];
  }

  // The till refused a sale: which piece, and how many of it are left ("… (black / 38) — only 0 left").
  const short = message.match(/^(.+?) — only (\d+) left$/);
  if (short) {
    const [, piece, left] = short;
    if (language === "en") return Number(left) === 0 ? `${piece}: sold out` : `${piece}: only ${left} left`;
    return Number(left) === 0 ? `${piece}: نفدت من المخزون` : `${piece}: المتبقي منها ${left} فقط`;
  }

  const containsArabic = /[\u0600-\u06ff]/.test(message);
  if ((language === "ar" && containsArabic) || (language === "en" && !containsArabic)) {
    return message;
  }
  // Only digits and signs (an amount, a scanned code) read the same in both.
  if (!/\p{L}/u.test(message)) return message;

  // Unknown server messages may not be suitable for the selected language.
  // Keep them out of the UI and use one consistent localized fallback.
  return GENERIC_ERROR[language];
}

export function userFriendlyErrorTitle(title: unknown, language: UiLanguage = currentUiLanguage()): string {
  const message = normalizeMessage(extractMessage(title));
  if (!message || TECHNICAL_ERROR_PATTERN.test(message) || message.length > 80) return ERROR_TITLE[language];
  const containsArabic = /[\u0600-\u06ff]/.test(message);
  if ((language === "ar" && containsArabic) || (language === "en" && !containsArabic)) return message;
  return ERROR_TITLE[language];
}
