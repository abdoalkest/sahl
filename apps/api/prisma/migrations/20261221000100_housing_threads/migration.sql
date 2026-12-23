CREATE TABLE "housing_threads" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "lastMessageAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "housing_threads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "housing_messages" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "housing_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "housing_threads_propertyId_studentId_key" ON "housing_threads"("propertyId", "studentId");
CREATE INDEX "housing_threads_ownerUserId_lastMessageAt_idx" ON "housing_threads"("ownerUserId", "lastMessageAt");
CREATE INDEX "housing_threads_studentId_lastMessageAt_idx" ON "housing_threads"("studentId", "lastMessageAt");
CREATE INDEX "housing_messages_threadId_createdAt_idx" ON "housing_messages"("threadId", "createdAt");

ALTER TABLE "housing_threads" ADD CONSTRAINT "housing_threads_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "housing_threads" ADD CONSTRAINT "housing_threads_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "housing_threads" ADD CONSTRAINT "housing_threads_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "housing_messages" ADD CONSTRAINT "housing_messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "housing_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "housing_messages" ADD CONSTRAINT "housing_messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
