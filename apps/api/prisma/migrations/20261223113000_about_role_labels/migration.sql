-- The about page named the two roles in English inside Arabic prose
-- ("الإدارة (Admin)", "الطالب (User)"). A reader of the Arabic page gets the
-- Arabic name for the role (owner, 23 Dec 2026).
UPDATE "platform_pages"
SET "body_ar" = replace(replace("body_ar", 'الإدارة (Admin)', 'الإدارة (مدير النظام)'), 'الطالب (User)', 'الطالب (مستخدم)'),
    "updated_at" = now()
WHERE "key" = 'about';
