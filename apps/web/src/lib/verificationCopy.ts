/** The words the verification screens share, so the dashboard and /join cannot drift. */

export const DOCUMENT_NAMES: Record<string, [string, string]> = {
  NATIONAL_ID_FRONT: ['البطاقة الشخصية', 'National ID'],
  NATIONAL_ID_BACK: ['ظهر البطاقة', 'National ID (back)'],
  DRIVING_LICENSE: ['رخصة القيادة', 'Driving licence'],
  VEHICLE_REGISTRATION: ['رخصة السيارة', 'Vehicle registration'],
  VEHICLE_INSURANCE: ['تأمين السيارة', 'Vehicle insurance'],
  STUDENT_CARD: ['كارنيه الطالب', 'Student card'],
  PROFILE_PHOTO: ['صورة شخصية', 'Profile photo'],
  PROPERTY_DEED: ['ملكية العقار', 'Property ownership paper'],
  RENTAL_RIGHT_PROOF: ['حق التأجير', 'Right to rent'],
  COMMERCIAL_REGISTER: ['السجل التجاري', 'Commercial register'],
  TAX_CARD: ['البطاقة الضريبية', 'Tax card'],
  BUSINESS_AUTHORIZATION: ['تفويض النشاط', 'Business authorisation'],
  OTHER: ['مستند تاني', 'Another document'],
};

/** [Arabic label, English label, what it means for you now, same in English]. */
export const STATUS: Record<string, [string, string, string, string]> = {
  NOT_SUBMITTED: ['مسودة', 'Draft', 'المستندات لسه ما اتبعتتش للمراجعة', 'documents not sent yet'],
  PENDING_REVIEW: ['قيد المراجعة', 'In review', 'الإدارة بتراجع المستندات دلوقتي', 'the administration is looking at it'],
  UNDER_REVIEW: ['قيد المراجعة', 'In review', 'الإدارة بتراجع المستندات دلوقتي', 'the administration is looking at it'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['مطلوب مستند إضافي', 'More documents needed', 'اقرا الملاحظة تحت وارفع المطلوب تاني', 'read the note below and send it again'],
  VERIFIED: ['موثّق', 'Verified', 'تقدر تنشر إعلاناتك دلوقتي', 'your listings can be published'],
  REJECTED: ['مرفوض', 'Rejected', 'اقرا السبب تحت', 'read the reason below'],
  SUSPENDED: ['موقوف', 'Suspended', 'الحساب موقوف، راجع الإدارة', 'the account is suspended, ask the administration'],
};

/** What the person should do next, in the order the screens show it. */
export const NEXT_STEP: Record<string, [string, string]> = {
  NOT_SUBMITTED: ['ارفع المستندات وابعت الطلب للمراجعة.', 'Attach the documents and send the request for review.'],
  PENDING_REVIEW: ['مفيش حاجة عليك دلوقتي. بنراجع، وهتوصلك رسالة أول ما يبقى فيه قرار.', 'Nothing for you to do. We are reviewing, and you will be told when there is a decision.'],
  UNDER_REVIEW: ['مفيش حاجة عليك دلوقتي. بنراجع، وهتوصلك رسالة أول ما يبقى فيه قرار.', 'Nothing for you to do. We are reviewing, and you will be told when there is a decision.'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['ارفع المستند اللي اتطلب في الملاحظة، وبعدها ابعت الطلب تاني.', 'Attach what the note asks for, then send the request again.'],
  VERIFIED: ['حسابك موثّق. تقدر تنشر وتدير شغلك من لوحتك.', 'Your account is verified. Publish and run your work from your dashboard.'],
  REJECTED: ['اقرا سبب الرفض. لو المشكلة في مستند، ارفع غيره وابعت تاني.', 'Read the reason. If it is about a document, attach another and send again.'],
};

export const fileSize = (bytes: number, locale: 'ar' | 'en'): string => {
  if (bytes < 1024) return locale === 'ar' ? `${bytes} بايت` : `${bytes} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
};
